import { useState, useMemo, useEffect, useCallback } from "react";
import {
  Calendar,
  Clock,
  MapPin,
  CheckCircle2,
  XCircle,
  CalendarPlus,
  AlertCircle,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  getStoredAppointments,
  saveStoredAppointments,
  completeAppointment,
  cancelAppointment,
} from "@/lib/psychologist-store";
import { useAuth } from "@/lib/auth-context";
import { supabase, hasRealSupabaseSession, isDemoUserId, UUID_REGEX } from "@/lib/supabase";
import type { Appointment, AppointmentStatus } from "@/lib/types";
import { ListaSolicitudes } from "./ListaSolicitudes";
import { DetalleCita } from "./DetalleCita";
import { getSolicitudesPsicologo, actualizarEstadoCitaPsicologo } from "../agenda/agenda-service";
import type { SolicitudCita } from "../agenda/types";

interface PsychologistAgendaProps {
  appointments?: Appointment[];
  onScheduleNew: () => void;
  onAppointmentsChange?: () => void;
}

const statusStyles: Record<AppointmentStatus, { label: string; surface: string }> = {
  confirmada: { label: "Confirmada", surface: "bg-teal/15 text-teal border-teal/30" },
  pendiente: { label: "Pendiente", surface: "bg-amber-100 text-amber-800 border-amber-300" },
  realizada: { label: "Realizada", surface: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  no_asistio: { label: "No asistió", surface: "bg-purple-100 text-purple-800 border-purple-300" },
  cancelada: { label: "Cancelada", surface: "bg-rose-100 text-rose-800 border-rose-300" },
};

function formatFriendlyDate(dateStr: string) {
  try {
    const parts = dateStr.split("-").map(Number);
    if (parts.length !== 3) return dateStr;
    const year = parts[0] ?? 2026;
    const month = parts[1] ?? 1;
    const day = parts[2] ?? 1;
    const dateObj = new Date(year, month - 1, day);
    const formatted = dateObj.toLocaleDateString("es-MX", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    // Capitalize first letter
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return dateStr;
  }
}

export function PsychologistAgenda({
  appointments: externalAppointments,
  onScheduleNew,
  onAppointmentsChange,
}: PsychologistAgendaProps) {
  const { user } = useAuth();
  const isRealUser = Boolean(user?.id && !isDemoUserId(user.id));

  const [internalAppointments, setInternalAppointments] = useState<Appointment[]>(() =>
    isRealUser ? [] : getStoredAppointments(),
  );
  const [sesionesAppointments, setSesionesAppointments] = useState<Appointment[]>([]);

  const appointments = useMemo(() => {
    const base = externalAppointments || internalAppointments;
    if (sesionesAppointments.length === 0) return base;
    const seen = new Set<string>();
    const merged: Appointment[] = [];
    for (const apt of [...sesionesAppointments, ...base]) {
      if (!seen.has(apt.id)) {
        seen.add(apt.id);
        merged.push(apt);
      }
    }
    return merged;
  }, [sesionesAppointments, externalAppointments, internalAppointments]);

  const [filter, setFilter] = useState<"all" | "upcoming" | "past">("all");
  const [completingApt, setCompletingApt] = useState<Appointment | null>(null);
  const [cancellingApt, setCancellingApt] = useState<Appointment | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const upcomingCount = useMemo(
    () => appointments.filter((a) => a.status === "confirmada" || a.status === "pendiente").length,
    [appointments],
  );

  const pastCount = useMemo(
    () =>
      appointments.filter(
        (a) => a.status === "realizada" || a.status === "no_asistio" || a.status === "cancelada",
      ).length,
    [appointments],
  );

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (filter === "upcoming") {
        return a.status === "confirmada" || a.status === "pendiente";
      }
      if (filter === "past") {
        return a.status === "realizada" || a.status === "no_asistio" || a.status === "cancelada";
      }
      return true;
    });
  }, [appointments, filter]);

  const handleConfirmComplete = async () => {
    if (!completingApt) return;
    const isRealSession = (await hasRealSupabaseSession()) || isRealUser;

    if (isRealSession && UUID_REGEX.test(completingApt.id)) {
      const res = await actualizarEstadoCitaPsicologo(completingApt.id, "completada");
      if (!res.ok) {
        toast.error("No se pudo marcar la cita como completada en Supabase.");
        return;
      }
      setCompletingApt(null);
      setFilter("past");
      await fetchSolicitudes();
      onAppointmentsChange?.();
      toast.success("Sesión completada y guardada en Supabase.");
      return;
    }

    const result = completeAppointment(completingApt.id);
    setInternalAppointments(result.appointments);
    setCompletingApt(null);
    setFilter("past");
    onAppointmentsChange?.();
    toast.success("Sesión completada y registrada en bitácora");
  };

  const handleConfirmCancel = async () => {
    if (!cancellingApt) return;
    const isRealSession = (await hasRealSupabaseSession()) || isRealUser;

    if (isRealSession && UUID_REGEX.test(cancellingApt.id)) {
      const res = await actualizarEstadoCitaPsicologo(
        cancellingApt.id,
        "cancelada",
        "Cancelada desde agenda clínica",
      );
      if (!res.ok) {
        toast.error("No se pudo cancelar la cita en Supabase.");
        return;
      }
      setCancellingApt(null);
      setFilter("past");
      await fetchSolicitudes();
      onAppointmentsChange?.();
      toast.success("Cita cancelada en Supabase.");
      return;
    }

    const updated = cancelAppointment(cancellingApt.id);
    setInternalAppointments(updated);
    setCancellingApt(null);
    setFilter("past");
    onAppointmentsChange?.();
    toast.success("Cita cancelada");
  };

  // Estados para PB-009 Solicitudes de Citas Presenciales
  const [activeTab, setActiveTab] = useState<"pb009" | "clasica">("pb009");
  const [solicitudes, setSolicitudes] = useState<SolicitudCita[]>([]);
  const [selectedCita, setSelectedCita] = useState<SolicitudCita | null>(null);
  const [triggerAbandono, setTriggerAbandono] = useState(false);
  const [isLoadingSolicitudes, setIsLoadingSolicitudes] = useState(false);

  const fetchSesiones = useCallback(async () => {
    const isRealSession = (await hasRealSupabaseSession()) || isRealUser;
    if (!isRealSession) {
      setSesionesAppointments([]);
      return;
    }

    try {
      const { data: sesionesRows, error } = await supabase
        .from("sesiones")
        .select("id, estudiante_id, psicologo_id, fecha, estado, modalidad, creado_en")
        .order("fecha", { ascending: true });

      if (error || !Array.isArray(sesionesRows)) {
        return;
      }

      const patientByUserId = new Map<string, { iniciales?: string; folio?: string }>();
      const studentIds = Array.from(
        new Set(
          sesionesRows
            .map((row) => row.estudiante_id)
            .filter((id): id is string => typeof id === "string" && UUID_REGEX.test(id)),
        ),
      );

      if (studentIds.length > 0) {
        const { data: patientsData } = await supabase
          .from("pacientes")
          .select("user_id, iniciales, folio")
          .in("user_id", studentIds);
        if (Array.isArray(patientsData)) {
          for (const p of patientsData) {
            if (p.user_id) {
              patientByUserId.set(p.user_id, {
                iniciales: p.iniciales ?? undefined,
                folio: p.folio ?? undefined,
              });
            }
          }
        }
      }

      const mapEstado = (estado?: string | null): AppointmentStatus => {
        const normalized = (estado || "").toLowerCase().trim();
        if (normalized === "completada" || normalized === "realizada") return "realizada";
        if (normalized === "no_asistio") return "no_asistio";
        if (normalized === "cancelada") return "cancelada";
        if (normalized === "pendiente") return "pendiente";
        return "confirmada";
      };

      const parseFecha = (fecha?: string | null): { date: string; timeSlot: string } => {
        if (!fecha) return { date: "", timeSlot: "Por confirmar" };
        const date = fecha.slice(0, 10);
        if (fecha.includes("T") || fecha.includes(" ")) {
          const parsed = new Date(fecha);
          if (!Number.isNaN(parsed.getTime())) {
            const hh = String(parsed.getHours()).padStart(2, "0");
            const mm = String(parsed.getMinutes()).padStart(2, "0");
            return { date, timeSlot: `${hh}:${mm}` };
          }
        }
        return { date, timeSlot: "Horario de sesión" };
      };

      const mapped: Appointment[] = sesionesRows.map((row) => {
        const { date, timeSlot } = parseFecha(row.fecha);
        const studentInfo = row.estudiante_id ? patientByUserId.get(row.estudiante_id) : undefined;
        return {
          id: row.id,
          date,
          timeSlot,
          modality: row.modalidad === "virtual" ? "virtual" : "presencial",
          psychologistName: "Área de Psicología TESH",
          psychologistRole: "Psicología Clínica",
          locationOrLink:
            row.modalidad === "virtual"
              ? "Sesión en línea TESH"
              : "Consultorio 3, Edificio de Bienestar Integral TESH",
          status: mapEstado(row.estado),
          createdAt: row.creado_en || row.fecha || new Date().toISOString(),
          studentName: studentInfo?.iniciales
            ? `Estudiante ${studentInfo.iniciales}`
            : "Estudiante",
          folioTamizaje: studentInfo?.folio,
          sourceTable: "sesiones",
        };
      });

      setSesionesAppointments(mapped);
    } catch {
      // mantener sesiones previas si falla la consulta
    }
  }, [isRealUser]);

  const fetchSolicitudes = useCallback(async () => {
    setIsLoadingSolicitudes(true);
    try {
      const data = await getSolicitudesPsicologo();
      setSolicitudes(data);
    } finally {
      setIsLoadingSolicitudes(false);
    }
  }, []);

  useEffect(() => {
    void fetchSolicitudes();
    void fetchSesiones();
  }, [fetchSolicitudes, fetchSesiones]);

  const syncSessionEstado = async (
    id: string,
    nextEstado: "realizada" | "no_asistio" | "cancelada",
  ): Promise<{ updated: boolean; errorMessage?: string }> => {
    if (!UUID_REGEX.test(id)) {
      return { updated: false };
    }
    const { data, error } = await supabase
      .from("sesiones")
      .update({ estado: nextEstado })
      .eq("id", id)
      .select();

    if (error) {
      return { updated: false, errorMessage: error.message };
    }

    if (!Array.isArray(data) || data.length === 0) {
      return { updated: false };
    }

    return { updated: true };
  };

  const handleUpdateSessionEstado = async (
    apt: Appointment,
    nextEstado: "realizada" | "no_asistio" | "cancelada",
  ) => {
    const isRealSession = (await hasRealSupabaseSession()) || isRealUser;

    if (isRealSession && UUID_REGEX.test(apt.id)) {
      setUpdatingId(apt.id);
      try {
        const sesResult = await syncSessionEstado(apt.id, nextEstado);
        if (sesResult.errorMessage) {
          toast.error(sesResult.errorMessage);
          return;
        }

        if (!sesResult.updated) {
          if (apt.sourceTable === "sesiones") {
            toast.error("No se pudo actualizar la sesión (0 filas actualizadas).");
            return;
          }

          const solEstado = nextEstado === "realizada" ? "completada" : nextEstado;
          const { data: solData, error: solError } = await supabase
            .from("solicitudes_cita")
            .update({
              estado: solEstado,
              updated_at: new Date().toISOString(),
              ...(nextEstado === "cancelada"
                ? {
                    cancelado_por: "psicologo",
                    motivo_cancelacion: "Cancelada desde agenda clínica",
                  }
                : {}),
            })
            .eq("id", apt.id)
            .select();

          if (solError) {
            toast.error(solError.message);
            return;
          }
          if (!Array.isArray(solData) || solData.length === 0) {
            toast.error("No se pudo actualizar la cita (0 filas actualizadas).");
            return;
          }
        }

        await Promise.all([fetchSesiones(), fetchSolicitudes()]);
        onAppointmentsChange?.();
        const messages: Record<typeof nextEstado, string> = {
          realizada: "Sesión marcada como asistió (realizada).",
          no_asistio: "Inasistencia registrada (no asistió).",
          cancelada: "Cita cancelada.",
        };
        toast.success(messages[nextEstado]);
        return;
      } finally {
        setUpdatingId(null);
      }
    }

    const updated = getStoredAppointments().map((item) =>
      item.id === apt.id ? { ...item, status: nextEstado } : item,
    );
    saveStoredAppointments(updated);
    setInternalAppointments(updated);
    onAppointmentsChange?.();
    const localMessages: Record<typeof nextEstado, string> = {
      realizada: "Sesión marcada como asistió (realizada).",
      no_asistio: "Inasistencia registrada (no asistió).",
      cancelada: "Cita cancelada.",
    };
    toast.success(localMessages[nextEstado]);
  };

  const handleAceptar = async (id: string) => {
    await actualizarEstadoCitaPsicologo(id, "confirmada");
    toast.success("Cita confirmada exitosamente. Se notificó al estudiante.");
    fetchSolicitudes();
    onAppointmentsChange?.();
    if (selectedCita?.id === id) {
      setSelectedCita((prev) => (prev ? { ...prev, estado: "confirmada" } : null));
    }
  };

  const handleCancelar = async (id: string, motivo: string) => {
    const isRealSession = (await hasRealSupabaseSession()) || isRealUser;
    let sesUpdated = false;
    if (isRealSession && UUID_REGEX.test(id)) {
      const sesResult = await syncSessionEstado(id, "cancelada");
      if (sesResult.errorMessage) {
        toast.error(sesResult.errorMessage);
        return;
      }
      sesUpdated = sesResult.updated;
    }
    const res = await actualizarEstadoCitaPsicologo(id, "cancelada", motivo);
    if (isRealSession && UUID_REGEX.test(id)) {
      if (!res.ok) {
        toast.error("No se pudo cancelar la cita (error al actualizar).");
        return;
      }
      if (!sesUpdated) {
        const { data: verified } = await supabase
          .from("solicitudes_cita")
          .select("id, estado")
          .eq("id", id)
          .eq("estado", "cancelada")
          .maybeSingle();
        if (!verified) {
          toast.error("No se pudo cancelar la cita (0 filas actualizadas).");
          return;
        }
      }
    }
    toast.info("Cita cancelada.");
    await Promise.all([fetchSolicitudes(), fetchSesiones()]);
    onAppointmentsChange?.();
    if (selectedCita?.id === id) {
      setSelectedCita((prev) =>
        prev ? { ...prev, estado: "cancelada", motivo_cancelacion: motivo } : null,
      );
    }
  };

  const handleCompletar = async (id: string) => {
    const isRealSession = (await hasRealSupabaseSession()) || isRealUser;
    let sesUpdated = false;
    if (isRealSession && UUID_REGEX.test(id)) {
      const sesResult = await syncSessionEstado(id, "realizada");
      if (sesResult.errorMessage) {
        toast.error(sesResult.errorMessage);
        return;
      }
      sesUpdated = sesResult.updated;
    }
    const res = await actualizarEstadoCitaPsicologo(id, "completada");
    if (isRealSession && UUID_REGEX.test(id)) {
      if (!res.ok) {
        toast.error("No se pudo marcar la cita como asistió (error al actualizar).");
        return;
      }
      if (!sesUpdated) {
        const { data: verified } = await supabase
          .from("solicitudes_cita")
          .select("id, estado")
          .eq("id", id)
          .eq("estado", "completada")
          .maybeSingle();
        if (!verified) {
          toast.error("No se pudo marcar la cita como asistió (0 filas actualizadas).");
          return;
        }
      }
    }
    if (res.triggerEncuestaAlta) {
      toast.success(
        "Sesión completada. Se activó el trigger PB-021 (Encuesta de Satisfacción por Alta Clínica).",
      );
    } else {
      toast.success("Sesión completada y registrada en el expediente clínico.");
    }
    await Promise.all([fetchSolicitudes(), fetchSesiones()]);
    onAppointmentsChange?.();
    if (selectedCita?.id === id) {
      setSelectedCita((prev) => (prev ? { ...prev, estado: "completada" } : null));
    }
  };

  const handleNoAsistio = async (id: string) => {
    const isRealSession = (await hasRealSupabaseSession()) || isRealUser;
    let sesUpdated = false;
    if (isRealSession && UUID_REGEX.test(id)) {
      const sesResult = await syncSessionEstado(id, "no_asistio");
      if (sesResult.errorMessage) {
        toast.error(sesResult.errorMessage);
        return;
      }
      sesUpdated = sesResult.updated;
    }
    const res = await actualizarEstadoCitaPsicologo(id, "no_asistio");
    if (isRealSession && UUID_REGEX.test(id)) {
      if (!res.ok) {
        toast.error("No se pudo registrar la inasistencia (error al actualizar).");
        return;
      }
      if (!sesUpdated) {
        const { data: verified } = await supabase
          .from("solicitudes_cita")
          .select("id, estado")
          .eq("id", id)
          .eq("estado", "no_asistio")
          .maybeSingle();
        if (!verified) {
          toast.error("No se pudo registrar la inasistencia (0 filas actualizadas).");
          return;
        }
      }
    }
    if (res.triggerEncuestaAbandono) {
      setTriggerAbandono(true);
      toast.warning(
        "Alerta PB-021: El estudiante acumuló 2 inasistencias consecutivas. Se activó encuesta de satisfacción y abandono.",
      );
    } else {
      toast.info("Inasistencia registrada.");
    }
    await Promise.all([fetchSolicitudes(), fetchSesiones()]);
    onAppointmentsChange?.();
    if (selectedCita?.id === id) {
      setSelectedCita((prev) => (prev ? { ...prev, estado: "no_asistio" } : null));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl text-primary">Agenda de Citas</h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Sistema de solicitud y gestión de citas presenciales entre estudiante y psicólogo
            (PB-009).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            onClick={onScheduleNew}
            className="rounded-xl bg-teal text-white hover:bg-teal/90 gap-1.5 shadow-sm text-xs font-semibold h-9"
          >
            <CalendarPlus className="size-4" />
            <span>+ Agendar Cita con Paciente</span>
          </Button>
        </div>
      </div>

      {/* Pestañas PB-009 vs Agenda Clásica */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab("pb009");
            setSelectedCita(null);
          }}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition-all ${
            activeTab === "pb009"
              ? "bg-[#1c2474] text-white shadow-xs"
              : "border border-border bg-card text-foreground hover:bg-muted"
          }`}
        >
          Gestión de Solicitudes PB-009 ({solicitudes.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("clasica")}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition-all ${
            activeTab === "clasica"
              ? "bg-[#1c2474] text-white shadow-xs"
              : "border border-border bg-card text-foreground hover:bg-muted"
          }`}
        >
          Vista Clásica de Citas ({appointments.length})
        </button>
      </div>

      {activeTab === "pb009" ? (
        selectedCita ? (
          <DetalleCita
            cita={selectedCita}
            onAceptar={() => handleAceptar(selectedCita.id)}
            onCancelar={(motivo) => handleCancelar(selectedCita.id, motivo)}
            onCompletar={() => handleCompletar(selectedCita.id)}
            onNoAsistio={() => handleNoAsistio(selectedCita.id)}
            onBack={() => setSelectedCita(null)}
            triggerAbandonoActivo={triggerAbandono}
          />
        ) : (
          <ListaSolicitudes
            solicitudes={solicitudes}
            onSelectCita={(cita) => setSelectedCita(cita)}
            onAceptarCita={handleAceptar}
            onAsistioCita={handleCompletar}
            onNoAsistioCita={handleNoAsistio}
            onCancelarCita={(id) => {
              void handleCancelar(id, "Cancelada desde agenda clínica");
            }}
            isLoading={isLoadingSolicitudes}
          />
        )
      ) : (
        <div className="space-y-6">
          {/* Filtros unificados de la agenda */}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={filter === "all" ? "default" : "outline"}
              onClick={() => setFilter("all")}
              className={`h-8 rounded-lg text-xs ${
                filter === "all" ? "bg-primary text-primary-foreground" : "bg-card/70"
              }`}
            >
              Todas ({appointments.length})
            </Button>
            <Button
              size="sm"
              variant={filter === "upcoming" ? "default" : "outline"}
              onClick={() => setFilter("upcoming")}
              className={`h-8 rounded-lg text-xs ${
                filter === "upcoming" ? "bg-teal text-white" : "bg-card/70"
              }`}
            >
              Próximas ({upcomingCount})
            </Button>
            <Button
              size="sm"
              variant={filter === "past" ? "default" : "outline"}
              onClick={() => setFilter("past")}
              className={`h-8 rounded-lg text-xs ${
                filter === "past" ? "bg-accent text-accent-foreground" : "bg-card/70"
              }`}
            >
              Historial ({pastCount})
            </Button>
          </div>

          {/* Lista de citas */}
          <div className="grid gap-3">
            {filteredAppointments.length === 0 ? (
              <div className="p-12 text-center rounded-2xl border border-dashed border-border bg-card/50">
                <Calendar className="size-10 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm font-semibold text-foreground">No hay citas en este filtro</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Programa una sesión con tus estudiantes para brindarles acompañamiento.
                </p>
              </div>
            ) : (
              filteredAppointments.map((apt) => {
                const statusStyle = statusStyles[apt.status] || statusStyles.pendiente;
                const isCancelled = apt.status === "cancelada";
                const isUpdating = updatingId === apt.id;

                return (
                  <div
                    key={apt.id}
                    className={`ethereal-card p-4 sm:p-5 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4 border transition-all ${
                      isCancelled
                        ? "opacity-75 bg-muted/20 border-rose-200/50 dark:border-rose-950/40"
                        : "border-border/80 hover:border-border"
                    }`}
                  >
                    <div className="space-y-2 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={`${statusStyle.surface} text-xs font-bold`}
                        >
                          {statusStyle.label}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="bg-card text-muted-foreground border-border text-xs"
                        >
                          <span className="flex items-center gap-1">
                            <MapPin className="size-3 text-rose-500" /> Presencial
                          </span>
                        </Badge>
                        <span className="text-xs text-muted-foreground flex items-center gap-1 font-semibold">
                          <Clock className="size-3" />
                          {apt.timeSlot}
                        </span>
                        {apt.folioTamizaje && (
                          <Badge
                            variant="outline"
                            className="border-[#6857E4]/40 bg-[#6857E4]/10 text-primary font-mono text-[11px] font-bold"
                          >
                            Folio: {apt.folioTamizaje}
                          </Badge>
                        )}
                        {apt.serviceType && (
                          <Badge
                            variant="outline"
                            className="border-indigo-400/30 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold"
                          >
                            {apt.serviceType}
                          </Badge>
                        )}
                      </div>

                      <div>
                        {/* Nombre del paciente en fuente serif cursiva display legible sin elementos encimados */}
                        <h3 className="font-display italic text-lg sm:text-xl font-semibold text-primary tracking-tight">
                          {apt.studentName || "Paciente TESH"}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground mt-0.5 font-medium">
                          <span className="font-semibold text-foreground">
                            {formatFriendlyDate(apt.date)}
                          </span>
                          <span>•</span>
                          <span>{apt.locationOrLink}</span>
                        </div>

                        {apt.notes && (
                          <p className="text-xs text-foreground font-medium mt-2 bg-muted/30 p-2.5 rounded-xl border border-border/40">
                            {apt.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 self-end md:self-center shrink-0">
                      <Button
                        size="sm"
                        disabled={isUpdating || apt.status === "realizada"}
                        onClick={() => void handleUpdateSessionEstado(apt, "realizada")}
                        className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8 gap-1.5 font-semibold shadow-xs"
                      >
                        <CheckCircle2 className="size-3.5" />
                        <span>Asistió</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isUpdating || apt.status === "no_asistio"}
                        onClick={() => void handleUpdateSessionEstado(apt, "no_asistio")}
                        className="rounded-xl border-purple-300 text-purple-700 hover:bg-purple-50 dark:border-purple-900/50 dark:text-purple-300 dark:hover:bg-purple-950/30 text-xs h-8 gap-1.5 font-medium"
                      >
                        <UserX className="size-3.5" />
                        <span>No asistió</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isUpdating || apt.status === "cancelada"}
                        onClick={() => void handleUpdateSessionEstado(apt, "cancelada")}
                        className="rounded-xl border-rose-300 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs h-8 gap-1.5 font-medium"
                      >
                        <XCircle className="size-3.5" />
                        <span>Cancelar</span>
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Modal de confirmación para Marcar Completada */}
          <AlertDialog
            open={completingApt !== null}
            onOpenChange={(open) => {
              if (!open) setCompletingApt(null);
            }}
          >
            <AlertDialogContent className="rounded-2xl border-border bg-card">
              <AlertDialogHeader>
                <AlertDialogTitle className="font-display text-xl text-primary flex items-center gap-2">
                  <CheckCircle2 className="size-5 text-emerald-600" />
                  ¿Deseas marcar esta sesión como completada?
                </AlertDialogTitle>
                <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Al confirmar, la sesión con{" "}
                  <strong className="text-foreground">
                    {completingApt?.studentName || "el paciente"}
                  </strong>{" "}
                  se moverá al historial de citas y se registrará automáticamente una nota de
                  evolución en la bitácora clínica confidencial.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-2 sm:gap-0">
                <AlertDialogCancel className="rounded-xl text-xs h-9">Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleConfirmComplete}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-9 font-semibold"
                >
                  Confirmar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {/* Modal de confirmación para Cancelar Cita */}
          <AlertDialog
            open={cancellingApt !== null}
            onOpenChange={(open) => {
              if (!open) setCancellingApt(null);
            }}
          >
            <AlertDialogContent className="rounded-2xl border-border bg-card">
              <AlertDialogHeader>
                <AlertDialogTitle className="font-display text-xl text-destructive flex items-center gap-2">
                  <AlertCircle className="size-5 text-rose-600" />
                  ¿Estás seguro de cancelar esta cita?
                </AlertDialogTitle>
                <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Esta acción marcará la cita con{" "}
                  <strong className="text-foreground">
                    {cancellingApt?.studentName || "el paciente"}
                  </strong>{" "}
                  como cancelada. El paciente será notificado y la cita quedará registrada en el
                  historial.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-2 sm:gap-0">
                <AlertDialogCancel className="rounded-xl text-xs h-9">Volver</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleConfirmCancel}
                  className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs h-9 font-semibold"
                >
                  Confirmar cancelación
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  );
}
