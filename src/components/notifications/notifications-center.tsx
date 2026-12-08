import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  CheckCheck,
  Calendar,
  CalendarX,
  Clock,
  ShieldAlert,
  AlertTriangle,
  Sparkles,
  Info,
  ChevronRight,
  Inbox,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  getNotificationsForRole,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  type AppNotification,
} from "@/lib/notifications";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth-context";
import {
  getUnreadStudentAlerts,
  markStudentAlertaAsRead,
  type AlertaInasistencia,
} from "@/features/tutor/tutor-service";
import type { UserRole } from "@/lib/types";

interface NotificationsCenterProps {
  role: UserRole;
  onSelectCase?: (caseId: string) => void;
  onOpenAgenda?: () => void;
  redAlertsCount?: number;
}

interface RedAlertItem {
  folio: string;
  iniciales: string;
  carrera?: string;
  semestre?: string | number;
  ultimo_nivel?: string;
  phq9_total?: number;
  gad7_total?: number;
  bloqueado?: boolean;
  tiene_alerta_activa?: boolean;
  ultimo_tamizaje?: string;
}

export function NotificationsCenter({
  role,
  onSelectCase,
  onOpenAgenda,
  redAlertsCount: propRedAlertsCount,
}: NotificationsCenterProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [dbAlerts, setDbAlerts] = useState<AppNotification[]>([]);
  const [studentAlerts, setStudentAlerts] = useState<AlertaInasistencia[]>([]);
  const [filter, setFilter] = useState<"all" | "alerts" | "citas">("all");
  const [redAlertsViewCount, setRedAlertsViewCount] = useState<number | null>(null);
  const [, setRealtimeRedCases] = useState<RedAlertItem[]>([]);
  const toastedAlertIdsRef = useRef<Set<string>>(new Set());

  const formatStudentAlertText = useCallback((alerta: AlertaInasistencia) => {
    if (alerta.tipo_alerta === "no_asistio" || alerta.tipo_alerta === "inasistencia_repetida") {
      const dateMatch = alerta.mensaje.match(/\d{4}-\d{2}-\d{2}/);
      const fecha =
        dateMatch?.[0] ||
        new Date(alerta.created_at).toLocaleDateString("es-MX", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        });
      return {
        title: `No asististe a tu cita del ${fecha}. Por favor reagenda`,
        body: alerta.mensaje,
        type: "alerta_roja" as const,
      };
    }

    return {
      title: "Recordatorio: Tienes una cita pendiente con el psicólogo",
      body: alerta.mensaje,
      type: "cita_recordatorio" as const,
    };
  }, []);

  const loadNotifications = useCallback(() => {
    setNotifications(getNotificationsForRole(role));
  }, [role]);

  const loadStudentAlerts = useCallback(async () => {
    if (role !== "estudiante" || !user?.id) return;
    try {
      const list = await getUnreadStudentAlerts(user.id);
      setStudentAlerts(list);

      for (const alerta of list) {
        if (!toastedAlertIdsRef.current.has(alerta.id)) {
          toastedAlertIdsRef.current.add(alerta.id);
          const formatted = formatStudentAlertText(alerta);
          toast.info(formatted.title, { description: formatted.body });
        }
      }
    } catch {
      // Ignorar fallos transitorios
    }
  }, [role, user?.id, formatStudentAlertText]);

  // Consulta en tiempo real a la vista oficial para_psicologo
  const fetchRedAlertsFromView = useCallback(async () => {
    if (role !== "psicologo") return;
    try {
      const { data, error } = await supabase
        .from("para_psicologo")
        .select(
          "folio, iniciales, carrera, semestre, ultimo_nivel, phq9_total, gad7_total, bloqueado, tiene_alerta_activa, ultimo_tamizaje",
        )
        .eq("ultimo_nivel", "rojo");

      if (!error && Array.isArray(data)) {
        // Alertas de nivel 'rojo' pendientes de atención (bloqueado !== false o alerta activa)
        const pending = data.filter((p) => p.bloqueado !== false || p.tiene_alerta_activa === true);
        const count = pending.length > 0 ? pending.length : data.length;
        setRedAlertsViewCount(count);
        setRealtimeRedCases(data as RedAlertItem[]);
      }
    } catch {
      // Ignorar fallo transitorio de vista
    }
  }, [role]);

  useEffect(() => {
    loadNotifications();
    const interval = setInterval(loadNotifications, 5000);
    return () => clearInterval(interval);
  }, [loadNotifications]);

  useEffect(() => {
    if (role !== "estudiante") return;
    loadStudentAlerts();
    const interval = setInterval(loadStudentAlerts, 10000);
    return () => clearInterval(interval);
  }, [role, loadStudentAlerts]);

  const fetchDbAlertsForPsychologist = useCallback(async () => {
    if (role !== "psicologo") return;
    try {
      const { data: rawData, error } = await supabase
        .from("alertas")
        .select("*")
        .eq("atendida", false);

      const data = Array.isArray(rawData)
        ? [...rawData].sort((a, b) => {
            const ta = new Date(String(a.fecha || a.created_at || 0)).getTime();
            const tb = new Date(String(b.fecha || b.created_at || 0)).getTime();
            return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
          })
        : null;

      if (!error && Array.isArray(data)) {
        const mapped: AppNotification[] = data.map((row) => {
          const rawTipo = String(row.tipo || "").toLowerCase();
          let mappedType: AppNotification["type"] = "alerta_amarilla";
          let title = "Alerta clínica";
          let priority: AppNotification["priority"] = "media";
          let actionLabel = "Revisar";

          if (rawTipo === "cita_pendiente") {
            mappedType = "cita_pendiente";
            title = "Cita pendiente";
            priority = "media";
            actionLabel = "Ver en agenda";
          } else if (rawTipo === "no_asistio") {
            mappedType = "no_asistio";
            title = "No asistió a cita";
            priority = "alta";
            actionLabel = "Ver en agenda";
          } else if (rawTipo === "sin_cita") {
            mappedType = "sin_cita";
            title = "Paciente sin cita";
            priority = "alta";
            actionLabel = "Agendar cita";
          } else if (
            rawTipo === "alerta_roja" ||
            rawTipo === "item9_positivo" ||
            rawTipo === "phq9_grave" ||
            rawTipo === "gad7_grave" ||
            rawTipo === "emergencia"
          ) {
            mappedType = "alerta_roja";
            title = "Alerta Prioritaria — Nivel Rojo";
            priority = "alta";
            actionLabel = "Atender caso";
          } else if (rawTipo === "seguimiento_amarillo" || rawTipo === "alerta_amarilla") {
            mappedType = "alerta_amarilla";
            title = "Seguimiento preventivo";
            priority = "media";
            actionLabel = "Ver caso";
          }

          const rawFecha = row.fecha || row.created_at;
          const fechaStr = rawFecha
            ? new Date(String(rawFecha)).toLocaleDateString("es-MX", {
                day: "2-digit",
                month: "short",
              })
            : "Reciente";

          return {
            id: `db-alerta::${row.id}`,
            recipientRole: "psicologo",
            type: mappedType,
            title,
            message: String(row.mensaje || ""),
            timestamp: fechaStr,
            read: Boolean(row.atendida),
            priority,
            caseId: row.paciente_id ? String(row.paciente_id) : undefined,
            actionLabel,
          };
        });
        setDbAlerts(mapped);
      }
    } catch {
      // Ignorar fallos transitorios
    }
  }, [role]);

  useEffect(() => {
    if (role !== "psicologo") return;
    fetchRedAlertsFromView();
    fetchDbAlertsForPsychologist();

    const interval = setInterval(() => {
      fetchRedAlertsFromView();
      fetchDbAlertsForPsychologist();
    }, 10000);

    const channel = supabase
      .channel("psicologo-notifs-para-psicologo")
      .on("postgres_changes", { event: "*", schema: "public", table: "pacientes" }, () => {
        fetchRedAlertsFromView();
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "respuestas_tamizaje" },
        () => {
          fetchRedAlertsFromView();
        },
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "alertas" }, () => {
        fetchDbAlertsForPsychologist();
      })
      .subscribe();

    return () => {
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [role, fetchRedAlertsFromView, fetchDbAlertsForPsychologist]);

  const studentAlertNotifications: AppNotification[] =
    role === "estudiante"
      ? studentAlerts.map((alerta) => {
          const formatted = formatStudentAlertText(alerta);
          return {
            id: `student-alerta::${alerta.id}`,
            recipientRole: "estudiante",
            type: formatted.type,
            title: formatted.title,
            message: formatted.body,
            timestamp: new Date(alerta.created_at).toLocaleDateString("es-MX", {
              day: "2-digit",
              month: "short",
            }),
            read: Boolean(alerta.leida_estudiante),
            priority: "alta",
            actionLabel: "Agendar cita",
          };
        })
      : [];

  const isAlertNotificationType = (type: AppNotification["type"]) =>
    type === "alerta_roja" ||
    type === "alerta_amarilla" ||
    type === "cita_pendiente" ||
    type === "no_asistio" ||
    type === "sin_cita";

  const combinedNotifications = [...studentAlertNotifications, ...dbAlerts, ...notifications];
  const unreadCount = combinedNotifications.filter((n) => !n.read).length;

  const filteredNotifications = combinedNotifications.filter((n) => {
    if (filter === "alerts") {
      return isAlertNotificationType(n.type);
    }
    if (filter === "citas") {
      return n.type === "cita_nueva" || n.type === "cita_recordatorio";
    }
    return true;
  });

  const handleMarkAsRead = async (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (id.startsWith("student-alerta::")) {
      const realId = id.replace("student-alerta::", "");
      await markStudentAlertaAsRead(realId);
      setStudentAlerts((prev) => prev.filter((a) => a.id !== realId));
      return;
    }
    if (id.startsWith("db-alerta::")) {
      const realId = id.replace("db-alerta::", "");
      await supabase.from("alertas").update({ atendida: true }).eq("id", realId);
      setDbAlerts((prev) => prev.filter((a) => a.id !== id));
      return;
    }
    markNotificationAsRead(id);
    loadNotifications();
  };

  const handleMarkAllRead = async () => {
    for (const alerta of studentAlerts) {
      await markStudentAlertaAsRead(alerta.id);
    }
    setStudentAlerts([]);
    if (dbAlerts.length > 0) {
      const ids = dbAlerts.map((a) => a.id.replace("db-alerta::", ""));
      await supabase.from("alertas").update({ atendida: true }).in("id", ids);
      setDbAlerts([]);
    }
    markAllNotificationsAsRead(role);
    loadNotifications();
    toast.success("Todas las notificaciones marcadas como leídas");
  };

  const handleAction = async (notif: AppNotification) => {
    await handleMarkAsRead(notif.id);
    if (notif.id.startsWith("student-alerta::")) {
      setIsOpen(false);
      navigate({ to: "/citas" });
      return;
    }
    if ((notif.type === "cita_pendiente" || notif.type === "no_asistio") && onOpenAgenda) {
      setIsOpen(false);
      onOpenAgenda();
      return;
    }
    if (notif.caseId && onSelectCase) {
      setIsOpen(false);
      onSelectCase(notif.caseId);
      return;
    }
    if ((notif.type === "cita_nueva" || notif.type === "cita_recordatorio") && onOpenAgenda) {
      setIsOpen(false);
      onOpenAgenda();
      return;
    }
    toast.info(notif.title, { description: notif.message });
  };

  const renderIcon = (type: AppNotification["type"]) => {
    switch (type) {
      case "alerta_roja":
        return <ShieldAlert className="size-5 text-rose-600" />;
      case "alerta_amarilla":
        return <AlertTriangle className="size-5 text-amber-600" />;
      case "cita_pendiente":
        return <Clock className="size-5 text-amber-600 dark:text-amber-400" />;
      case "no_asistio":
        return <UserX className="size-5 text-purple-600 dark:text-purple-400" />;
      case "sin_cita":
        return <CalendarX className="size-5 text-orange-600 dark:text-orange-400" />;
      case "cita_nueva":
      case "cita_recordatorio":
        return <Calendar className="size-5 text-teal" />;
      case "checkin_nuevo":
        return <Sparkles className="size-5 text-indigo-500" />;
      default:
        return <Info className="size-5 text-muted-foreground" />;
    }
  };

  // Para psicólogo: contador oficial de alertas nivel "rojo" pendientes de atención
  const pendingRedCount =
    redAlertsViewCount !== null
      ? redAlertsViewCount
      : propRedAlertsCount !== undefined
        ? propRedAlertsCount
        : notifications.filter((n) => n.type === "alerta_roja" && !n.read).length;

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Centro de notificaciones y alertas"
          className="relative rounded-full bg-card/80 transition-colors hover:bg-card shadow-sm"
        >
          <Bell className="size-5 text-foreground" />
          {role === "psicologo"
            ? pendingRedCount > 0 && (
                <span
                  className="absolute -right-1 -top-1 flex min-w-5 h-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white shadow-md ring-2 ring-card animate-pulse"
                  title={`${pendingRedCount} alertas de nivel rojo pendientes de atención`}
                >
                  {pendingRedCount > 9 ? "9+" : pendingRedCount}
                </span>
              )
            : unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white shadow-sm ring-2 ring-card animate-pulse">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
        </Button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="w-full sm:max-w-md border-border bg-card p-0 flex flex-col h-full"
      >
        <SheetHeader className="p-5 border-b border-border/60 bg-muted/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="grid size-9 place-items-center rounded-xl bg-accent/15 text-accent">
                <Bell className="size-5" />
              </div>
              <div>
                <SheetTitle className="text-lg font-bold text-foreground">
                  {role === "psicologo" ? "Alertas y Notificaciones" : "Notificaciones"}
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground">
                  {role === "psicologo"
                    ? pendingRedCount > 0
                      ? `${pendingRedCount} alerta(s) nivel rojo pendientes (para_psicologo)`
                      : "Sin alertas críticas pendientes"
                    : unreadCount > 0
                      ? `${unreadCount} pendientes de atención`
                      : "Estás al día con tus avisos"}
                </SheetDescription>
              </div>
            </div>

            {unreadCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleMarkAllRead}
                className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1.5 px-2"
              >
                <CheckCheck className="size-3.5" />
                <span>Marcar leídas</span>
              </Button>
            )}
          </div>

          {role === "psicologo" && pendingRedCount > 0 && (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="size-2 rounded-full bg-rose-600 animate-ping" />
                <span className="font-bold text-rose-700 dark:text-rose-300">
                  {pendingRedCount}{" "}
                  {pendingRedCount === 1 ? "caso en nivel rojo" : "casos en nivel rojo"} por atender
                </span>
              </div>
              <Badge
                variant="destructive"
                className="bg-rose-600 text-[10px] font-bold text-white px-2 py-0.5"
              >
                Alta Prioridad
              </Badge>
            </div>
          )}

          <div className="flex items-center gap-1.5 pt-3">
            <Button
              size="sm"
              variant={filter === "all" ? "default" : "outline"}
              onClick={() => setFilter("all")}
              className={`h-7 rounded-lg text-xs px-2.5 ${
                filter === "all" ? "bg-primary text-primary-foreground" : "bg-card/70"
              }`}
            >
              Todas ({combinedNotifications.length})
            </Button>
            <Button
              size="sm"
              variant={filter === "alerts" ? "default" : "outline"}
              onClick={() => setFilter("alerts")}
              className={`h-7 rounded-lg text-xs px-2.5 ${
                filter === "alerts" ? "bg-rose-500 text-white" : "bg-card/70"
              }`}
            >
              Alertas ({combinedNotifications.filter((n) => isAlertNotificationType(n.type)).length}
              )
            </Button>
            <Button
              size="sm"
              variant={filter === "citas" ? "default" : "outline"}
              onClick={() => setFilter("citas")}
              className={`h-7 rounded-lg text-xs px-2.5 ${
                filter === "citas" ? "bg-teal text-white" : "bg-card/70"
              }`}
            >
              Citas ({combinedNotifications.filter((n) => n.type.startsWith("cita")).length})
            </Button>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {filteredNotifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
              <div className="grid size-14 place-items-center rounded-2xl bg-muted/40 mb-3 text-muted-foreground">
                <Inbox className="size-7" />
              </div>
              <p className="text-sm font-semibold text-foreground">No hay notificaciones</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                No tienes alertas en este filtro en este momento.
              </p>
            </div>
          ) : (
            filteredNotifications.map((notif) => {
              const isAlert = notif.type === "alerta_roja";
              const isCitaPendiente = notif.type === "cita_pendiente";
              const isNoAsistio = notif.type === "no_asistio";
              const isSinCita = notif.type === "sin_cita";
              const cardClass = notif.read
                ? "bg-card/50 border-border/50 hover:bg-card hover:border-border"
                : isAlert
                  ? "bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50 shadow-sm"
                  : isCitaPendiente
                    ? "bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50 shadow-sm"
                    : isNoAsistio
                      ? "bg-purple-50/70 dark:bg-purple-950/20 border-purple-200 dark:border-purple-900/50 shadow-sm"
                      : isSinCita
                        ? "bg-orange-50/70 dark:bg-orange-950/20 border-orange-200 dark:border-orange-900/50 shadow-sm"
                        : "bg-lavender-soft/70 border-accent/20 shadow-sm";
              const iconContainerClass = isAlert
                ? "bg-rose-100 dark:bg-rose-900/40"
                : isCitaPendiente
                  ? "bg-amber-100 dark:bg-amber-900/40"
                  : isNoAsistio
                    ? "bg-purple-100 dark:bg-purple-900/40"
                    : isSinCita
                      ? "bg-orange-100 dark:bg-orange-900/40"
                      : notif.type.startsWith("cita")
                        ? "bg-teal/15"
                        : "bg-accent/15";

              return (
                <div
                  key={notif.id}
                  onClick={() => handleAction(notif)}
                  className={`relative p-3.5 rounded-2xl border transition-all cursor-pointer group ${cardClass}`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`grid size-9 shrink-0 place-items-center rounded-xl ${iconContainerClass}`}
                    >
                      {renderIcon(notif.type)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h4
                          className={`text-xs font-bold truncate ${
                            !notif.read ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {notif.title}
                        </h4>
                        <span className="text-[10px] text-muted-foreground shrink-0">
                          {notif.timestamp}
                        </span>
                      </div>

                      <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                        {notif.message}
                      </p>

                      <div className="mt-2.5 flex items-center justify-between pt-1">
                        {notif.actionLabel ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent group-hover:underline">
                            {notif.actionLabel}
                            <ChevronRight className="size-3" />
                          </span>
                        ) : (
                          <span />
                        )}

                        {!notif.read && (
                          <span className="size-2 rounded-full bg-accent ring-2 ring-card shrink-0" />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
