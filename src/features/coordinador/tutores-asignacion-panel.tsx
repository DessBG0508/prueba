import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Copy,
  GraduationCap,
  Grid3X3,
  Plus,
  RefreshCw,
  Save,
  Search,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  TESH_PERIODOS_SUGERIDOS,
  TESH_TUTORIAS_CARRERAS,
  assignTutorToGroup,
  copyTutorAssignmentsFromPreviousPeriod,
  createTutorAccount,
  getAllStudentsForDirectivo,
  getAllTutorGroupAssignments,
  getCanalizaciones,
  getCoordinadorProfilesDiagnostic,
  getPeriodoParityInfo,
  getPreviousPeriodo,
  getTutorProfiles,
  previewStudentSemesterPromotion,
  promoteStudentsToNextSemester,
  promoteUserToTutor,
  saveBulkTutorAssignments,
  updateStudentAcademicGroup,
  updateTutorAssignment,
  type CanalizacionEstado,
  type CanalizacionRecord,
  type StudentPromotionPreview,
  type TutorGrupoAssignment,
  type TutorProfile,
  type TutorStudentItem,
} from "@/features/tutor/tutor-service";

export type PanelTab = "asignaciones" | "estudiantes" | "canalizaciones";

interface TutoresAsignacionPanelProps {
  activeTab?: PanelTab;
  onTabChange?: (tab: PanelTab) => void;
  hideInternalTabs?: boolean;
}

interface GridRowItem {
  key: string;
  carrera: string;
  semestre: string;
  grupo: string;
}

const SEMESTRES = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

const ESTADO_BADGE: Record<CanalizacionEstado, { label: string; cls: string }> = {
  pendiente: {
    label: "Pendiente",
    cls: "border-amber-200 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  },
  aceptada: {
    label: "Aceptada",
    cls: "border-blue-200 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300",
  },
  completada: {
    label: "Completada",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
  },
  rechazada: {
    label: "Rechazada",
    cls: "border-rose-200 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
  },
};

function makeGridKey(carrera: string, semestre: string, grupo: string): string {
  return `${carrera.trim().toLowerCase()}|${semestre.trim()}|${grupo.trim().toLowerCase()}`;
}

function formatFecha(iso?: string): string {
  if (!iso) return "Reciente";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "Reciente";
    return format(d, "dd MMM yyyy", { locale: es });
  } catch {
    return "Reciente";
  }
}

export function TutoresAsignacionPanel({
  activeTab: controlledTab,
  onTabChange,
  hideInternalTabs = false,
}: TutoresAsignacionPanelProps = {}) {
  const [internalTab, setInternalTab] = useState<PanelTab>("asignaciones");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: PanelTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const [tutores, setTutores] = useState<TutorProfile[]>([]);
  const [allProfiles, setAllProfiles] = useState<TutorProfile[]>([]);
  const [allAsignaciones, setAllAsignaciones] = useState<TutorGrupoAssignment[]>([]);
  const [canalizaciones, setCanalizaciones] = useState<CanalizacionRecord[]>([]);
  const [estudiantes, setEstudiantes] = useState<TutorStudentItem[]>([]);
  const [rlsBlockedSuspected, setRlsBlockedSuspected] = useState(false);
  const [isSyncingFromProfiles, setIsSyncingFromProfiles] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Selector de periodo académico
  const [selectedPeriodo, setSelectedPeriodo] = useState<string>("2026-2");
  const [customPeriodoInput, setCustomPeriodoInput] = useState("");
  const [showCustomPeriodo, setShowCustomPeriodo] = useState(false);
  const [showInactiveRows, setShowInactiveRows] = useState(false);
  const [isCopyingPeriod, setIsCopyingPeriod] = useState(false);

  // Grilla de asignación masiva
  const [showBulkGrid, setShowBulkGrid] = useState(true);
  const [groupsPerSemester, setGroupsPerSemester] = useState<1 | 2 | 3>(1);
  const [gridCareerFilter, setGridCareerFilter] = useState<string>("all");
  const [gridSemesterFilter, setGridSemesterFilter] = useState<string>("all");
  const [gridOnlyUnassigned, setGridOnlyUnassigned] = useState(false);
  const [gridOnlyPeriodParity, setGridOnlyPeriodParity] = useState(true);
  const [gridSelections, setGridSelections] = useState<Record<string, string>>({});
  const [extraGroups, setExtraGroups] = useState<GridRowItem[]>([]);
  const [isSavingBulk, setIsSavingBulk] = useState(false);

  // Promoción automática de semestre y grupo por periodo
  const [showPromoteDialog, setShowPromoteDialog] = useState(false);
  const [promotionPreview, setPromotionPreview] = useState<StudentPromotionPreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isPromotingStudents, setIsPromotingStudents] = useState(false);

  // Modal Agregar / Promover Tutor
  const [showAddTutorModal, setShowAddTutorModal] = useState(false);
  const [addTutorMode, setAddTutorMode] = useState<"create" | "promote">("create");
  const [newTutorNombre, setNewTutorNombre] = useState("");
  const [newTutorEmail, setNewTutorEmail] = useState("");
  const [newTutorPassword, setNewTutorPassword] = useState("");
  const [newTutorMatricula, setNewTutorMatricula] = useState("");
  const [promoteUserId, setPromoteUserId] = useState("");
  const [tutorAssignInitialGroup, setTutorAssignInitialGroup] = useState(true);
  const [newTutorCarrera, setNewTutorCarrera] = useState<string>("PA");
  const [newTutorCustomCarrera, setNewTutorCustomCarrera] = useState("");
  const [newTutorSemestre, setNewTutorSemestre] = useState<string>("1");
  const [newTutorGrupo, setNewTutorGrupo] = useState<string>("PA");
  const [isSavingTutor, setIsSavingTutor] = useState(false);

  // Modal Asignación Rápida (incluyendo PA o grupos personalizados)
  const [showQuickAssignModal, setShowQuickAssignModal] = useState(false);
  const [quickTutorId, setQuickTutorId] = useState("");
  const [quickCarrera, setQuickCarrera] = useState<string>("PA");
  const [quickCustomCarrera, setQuickCustomCarrera] = useState("");
  const [quickSemestre, setQuickSemestre] = useState<string>("1");
  const [quickGrupo, setQuickGrupo] = useState<string>("PA");
  const [isSavingQuickAssign, setIsSavingQuickAssign] = useState(false);

  // Gestión de estudiantes que recursan
  const [studentSearch, setStudentSearch] = useState("");
  const [studentCareerFilter, setStudentCareerFilter] = useState<string>("all");
  const [editingStudent, setEditingStudent] = useState<TutorStudentItem | null>(null);
  const [editCarrera, setEditCarrera] = useState<string>(TESH_TUTORIAS_CARRERAS[0]);
  const [editSemestre, setEditSemestre] = useState<string>("1");
  const [editGrupo, setEditGrupo] = useState<string>("101");
  const [isUpdatingStudent, setIsUpdatingStudent] = useState(false);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [profiles, profDiag, groupAssignments, allCanalizaciones, studentsList] =
        await Promise.all([
          getTutorProfiles(),
          getCoordinadorProfilesDiagnostic(),
          getAllTutorGroupAssignments(),
          getCanalizaciones(),
          getAllStudentsForDirectivo(),
        ]);
      setTutores(profiles);
      setAllProfiles(profDiag.profiles);
      setRlsBlockedSuspected(profDiag.rlsBlockedSuspected);
      setAllAsignaciones(groupAssignments);
      setCanalizaciones(allCanalizaciones);
      setEstudiantes(studentsList);
    } catch {
      toast.error("No se pudieron cargar los datos de tutorías.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Lista combinada de periodos disponibles
  const availablePeriodos = useMemo(() => {
    const set = new Set<string>([...TESH_PERIODOS_SUGERIDOS]);
    allAsignaciones.forEach((a) => {
      if (a.periodo) set.add(a.periodo);
    });
    if (selectedPeriodo) set.add(selectedPeriodo);
    return Array.from(set).sort();
  }, [allAsignaciones, selectedPeriodo]);

  const previousPeriodo = useMemo(() => getPreviousPeriodo(selectedPeriodo), [selectedPeriodo]);
  const periodoInfo = useMemo(() => getPeriodoParityInfo(selectedPeriodo), [selectedPeriodo]);

  useEffect(() => {
    if (
      gridOnlyPeriodParity &&
      gridSemesterFilter !== "all" &&
      !periodoInfo.semestres.includes(gridSemesterFilter)
    ) {
      setGridSemesterFilter("all");
    }
  }, [gridOnlyPeriodParity, gridSemesterFilter, periodoInfo]);

  // Asignaciones del periodo seleccionado
  const periodAssignments = useMemo(() => {
    return allAsignaciones
      .filter((a) => (a.periodo || "2026-2") === selectedPeriodo)
      .sort((a, b) => {
        const c = a.carrera.localeCompare(b.carrera, "es");
        if (c !== 0) return c;
        const s = Number(a.semestre) - Number(b.semestre);
        if (!isNaN(s) && s !== 0) return s;
        return a.grupo.localeCompare(b.grupo, "es");
      });
  }, [allAsignaciones, selectedPeriodo]);

  const activePeriodAssignments = useMemo(
    () => periodAssignments.filter((a) => a.activo !== false),
    [periodAssignments],
  );

  // Mapa 1 tutor -> 1 grupo activo en el periodo seleccionado
  const activeTutorAssignmentMap = useMemo(() => {
    const map = new Map<string, TutorGrupoAssignment>();
    for (const a of activePeriodAssignments) {
      if (!map.has(a.tutor_id)) {
        map.set(a.tutor_id, a);
      }
    }
    return map;
  }, [activePeriodAssignments]);

  const visiblePeriodAssignments = useMemo(
    () => (showInactiveRows ? periodAssignments : activePeriodAssignments),
    [showInactiveRows, periodAssignments, activePeriodAssignments],
  );

  const previousPeriodHasAssignments = useMemo(() => {
    return allAsignaciones.some((a) => (a.periodo || "2026-2") === previousPeriodo);
  }, [allAsignaciones, previousPeriodo]);

  // Carreras dinámicas: 7 oficiales + cualquier programa/carrera real en BD (ej. PA)
  const dynamicCareers = useMemo(() => {
    const set = new Set<string>([...TESH_TUTORIAS_CARRERAS]);
    allAsignaciones.forEach((a) => {
      if (a.carrera && a.carrera !== "Sin asignar") set.add(a.carrera.trim());
    });
    estudiantes.forEach((e) => {
      if (e.carrera && e.carrera !== "Sin asignar") set.add(e.carrera.trim());
    });
    tutores.forEach((t) => {
      if (t.carrera && t.carrera !== "Sin asignar") set.add(t.carrera.trim());
    });
    return Array.from(set);
  }, [allAsignaciones, estudiantes, tutores]);

  const promotableProfiles = useMemo(
    () =>
      allProfiles.filter(
        (p) => (p.rol || "").toLowerCase() !== "tutor" && (p.rol || "").toLowerCase() !== "tutores",
      ),
    [allProfiles],
  );

  // Sincronizar selecciones de la grilla con asignaciones activas del periodo elegido + grupos reales de estudiantes/tutores
  const syncGridWithSelectedPeriod = useCallback(
    (
      sourceAssignments: TutorGrupoAssignment[],
      studentRows: TutorStudentItem[],
      tutorRows: TutorProfile[],
    ) => {
      const nextSelections: Record<string, string> = {};
      const extras: GridRowItem[] = [];
      const standardSet = new Set<string>();
      const seenExtraKeys = new Set<string>();

      for (const career of TESH_TUTORIAS_CARRERAS) {
        for (const sem of SEMESTRES) {
          for (let gIdx = 1; gIdx <= groupsPerSemester; gIdx++) {
            const grp = `${sem}0${gIdx}`;
            standardSet.add(makeGridKey(career, sem, grp));
          }
        }
      }

      const usedTutorIdsInGrid = new Set<string>();

      sourceAssignments
        .filter((a) => a.activo !== false)
        .forEach((a) => {
          const semClean = String(a.semestre || "1").replace(/\D/g, "") || "1";
          const k = makeGridKey(a.carrera, semClean, a.grupo);
          if (!nextSelections[k] && !usedTutorIdsInGrid.has(a.tutor_id)) {
            nextSelections[k] = a.tutor_id;
            usedTutorIdsInGrid.add(a.tutor_id);
          }
          if (!standardSet.has(k) && !seenExtraKeys.has(k)) {
            seenExtraKeys.add(k);
            extras.push({
              key: k,
              carrera: a.carrera,
              semestre: semClean,
              grupo: a.grupo,
            });
          }
        });

      // Prellenar celdas sin asignar cuando el perfil del tutor ya indica carrera, semestre y grupo (sin repetir tutor)
      tutorRows.forEach((t) => {
        if (!t.carrera || t.carrera === "Sin asignar" || !t.grupo || t.grupo === "Sin asignar") {
          return;
        }
        const semClean = String(t.semestre || "1").replace(/\D/g, "") || "1";
        const k = makeGridKey(t.carrera, semClean, t.grupo);
        if (!nextSelections[k] && !usedTutorIdsInGrid.has(t.id)) {
          nextSelections[k] = t.id;
          usedTutorIdsInGrid.add(t.id);
        }
        if (!standardSet.has(k) && !seenExtraKeys.has(k)) {
          seenExtraKeys.add(k);
          extras.push({
            key: k,
            carrera: t.carrera,
            semestre: semClean,
            grupo: t.grupo,
          });
        }
      });

      studentRows.forEach((st) => {
        if (
          !st.carrera ||
          st.carrera === "Sin asignar" ||
          !st.grupo ||
          st.grupo === "Sin asignar"
        ) {
          return;
        }
        const semClean = String(st.semestre || "1").replace(/\D/g, "") || "1";
        const k = makeGridKey(st.carrera, semClean, st.grupo);
        if (!standardSet.has(k) && !seenExtraKeys.has(k)) {
          seenExtraKeys.add(k);
          extras.push({
            key: k,
            carrera: st.carrera,
            semestre: semClean,
            grupo: st.grupo,
          });
        }
      });

      setGridSelections(nextSelections);
      setExtraGroups(extras);
    },
    [groupsPerSemester],
  );

  useEffect(() => {
    syncGridWithSelectedPeriod(periodAssignments, estudiantes, tutores);
  }, [selectedPeriodo, periodAssignments, estudiantes, tutores, syncGridWithSelectedPeriod]);

  // Filas base de la grilla (7 carreras × 9 semestres × 1-3 grupos) + extras reales (PA, etc.)
  const allGridRows = useMemo<GridRowItem[]>(() => {
    const rows: GridRowItem[] = [];
    const seenKeys = new Set<string>();

    for (const carrera of TESH_TUTORIAS_CARRERAS) {
      for (const sem of SEMESTRES) {
        for (let gIdx = 1; gIdx <= groupsPerSemester; gIdx++) {
          const grupo = `${sem}0${gIdx}`;
          const key = makeGridKey(carrera, sem, grupo);
          seenKeys.add(key);
          rows.push({ key, carrera, semestre: sem, grupo });
        }
      }
    }

    for (const extra of extraGroups) {
      if (!seenKeys.has(extra.key)) {
        seenKeys.add(extra.key);
        rows.push(extra);
      }
    }

    return rows.sort((a, b) => {
      const c = a.carrera.localeCompare(b.carrera, "es");
      if (c !== 0) return c;
      const s = Number(a.semestre) - Number(b.semestre);
      if (!isNaN(s) && s !== 0) return s;
      return a.grupo.localeCompare(b.grupo, "es");
    });
  }, [groupsPerSemester, extraGroups]);

  const filteredGridRows = useMemo(() => {
    return allGridRows.filter((row) => {
      const isPA =
        row.carrera.trim().toUpperCase() === "PA" || row.grupo.trim().toUpperCase() === "PA";
      if (
        gridOnlyPeriodParity &&
        periodoInfo.parity !== "todos" &&
        !isPA &&
        !periodoInfo.semestres.includes(row.semestre)
      ) {
        return false;
      }
      if (gridCareerFilter !== "all" && row.carrera !== gridCareerFilter) return false;
      if (gridSemesterFilter !== "all" && row.semestre !== gridSemesterFilter) return false;
      if (gridOnlyUnassigned && gridSelections[row.key]) return false;
      return true;
    });
  }, [
    allGridRows,
    gridOnlyPeriodParity,
    periodoInfo,
    gridCareerFilter,
    gridSemesterFilter,
    gridOnlyUnassigned,
    gridSelections,
  ]);

  const gridRowMetaMap = useMemo(() => {
    const map = new Map<string, GridRowItem>();
    for (const r of allGridRows) {
      map.set(r.key, r);
    }
    return map;
  }, [allGridRows]);

  const gridTutorUsedMap = useMemo(() => {
    const map = new Map<string, { rowKey: string; label: string }>();
    for (const [rKey, tId] of Object.entries(gridSelections)) {
      if (!tId) continue;
      if (!map.has(tId)) {
        const meta = gridRowMetaMap.get(rKey);
        map.set(tId, {
          rowKey: rKey,
          label: meta ? `${meta.grupo} (${meta.carrera})` : rKey,
        });
      }
    }
    return map;
  }, [gridSelections, gridRowMetaMap]);

  const selectedGridEntries = useMemo(() => {
    return allGridRows
      .filter((row) => Boolean(gridSelections[row.key]))
      .map((row) => {
        const tutorId = gridSelections[row.key];
        const tutor = tutores.find((t) => t.id === tutorId);
        return {
          ...row,
          tutor_id: tutorId,
          tutor_nombre: tutor?.nombre || "Tutor TESH",
        };
      });
  }, [allGridRows, gridSelections, tutores]);

  const handleOpenCreateFromScratch = () => {
    setShowBulkGrid(true);
    setGridSelections({});
    setGridCareerFilter("all");
    setGridSemesterFilter("all");
    setGridOnlyUnassigned(false);
    setTimeout(() => {
      document
        .getElementById("asignacion-masiva-grid")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  };

  const handleCopyFromPreviousPeriod = async () => {
    setIsCopyingPeriod(true);
    try {
      const res = await copyTutorAssignmentsFromPreviousPeriod({
        targetPeriodo: selectedPeriodo,
        sourcePeriodo: previousPeriodo,
      });

      if (!res.ok) {
        toast.error(res.error || `No se encontraron asignaciones en ${previousPeriodo}.`);
        return;
      }

      toast.success(
        `Se copiaron ${res.copiedCount} asignaciones de ${res.sourcePeriodo} a ${selectedPeriodo}. El periodo anterior quedó inactivo.`,
      );
      setShowBulkGrid(true);
      await loadAll();
    } finally {
      setIsCopyingPeriod(false);
    }
  };

  const handleSaveBulkAssignments = async () => {
    if (selectedGridEntries.length === 0) {
      toast.error("Selecciona al menos un tutor en la grilla para guardar.");
      return;
    }

    setIsSavingBulk(true);
    try {
      const res = await saveBulkTutorAssignments({
        periodo: selectedPeriodo,
        assignments: selectedGridEntries.map((item) => ({
          tutor_id: item.tutor_id,
          tutor_nombre: item.tutor_nombre,
          carrera: item.carrera,
          semestre: item.semestre,
          grupo: item.grupo,
        })),
      });

      if (!res.ok) {
        toast.error(res.error || "No se pudieron guardar las asignaciones.");
        return;
      }

      toast.success(
        `${res.savedCount} asignaciones guardadas en el periodo ${selectedPeriodo}. Las asignaciones previas de esos grupos se marcaron como inactivas.`,
      );
      await loadAll();
    } finally {
      setIsSavingBulk(false);
    }
  };

  const handleInlineTutorChange = async (asig: TutorGrupoAssignment, nextTutorId: string) => {
    const tutor = tutores.find((t) => t.id === nextTutorId);
    if (!tutor) return;
    const res = await updateTutorAssignment({
      id: asig.id,
      tutor_id: tutor.id,
      tutor_nombre: tutor.nombre,
    });
    if (!res.ok) {
      toast.error(res.error || "No se pudo cambiar el tutor.");
      return;
    }
    toast.success(`Grupo ${asig.grupo} (${asig.carrera}) actualizado a ${tutor.nombre}.`);
    await loadAll();
  };

  const handleToggleAssignmentActive = async (asig: TutorGrupoAssignment) => {
    const nextActivo = asig.activo === false;
    const res = await updateTutorAssignment({
      id: asig.id,
      activo: nextActivo,
    });
    if (!res.ok) {
      toast.error(res.error || "No se pudo actualizar el estado.");
      return;
    }
    toast.success(
      nextActivo
        ? `Asignación de ${asig.carrera} · Grupo ${asig.grupo} reactivada.`
        : `Asignación de ${asig.carrera} · Grupo ${asig.grupo} marcada como inactiva.`,
    );
    await loadAll();
  };

  const handleAddCustomPeriodo = () => {
    const clean = customPeriodoInput.trim();
    if (!clean) return;
    setSelectedPeriodo(clean);
    setCustomPeriodoInput("");
    setShowCustomPeriodo(false);
  };

  // Filtrado de estudiantes para la pestaña "Estudiantes" (recursamiento)
  const filteredEstudiantes = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return estudiantes.filter((st) => {
      const matchesCareer = studentCareerFilter === "all" || st.carrera === studentCareerFilter;
      const matchesQuery =
        q === "" || st.nombre.toLowerCase().includes(q) || st.matricula.toLowerCase().includes(q);
      return matchesCareer && matchesQuery;
    });
  }, [estudiantes, studentSearch, studentCareerFilter]);

  const handleOpenEditStudent = (st: TutorStudentItem) => {
    setEditingStudent(st);
    setEditCarrera(st.carrera || TESH_TUTORIAS_CARRERAS[0]);
    setEditSemestre(String(st.semestre || "1").replace(/\D/g, "") || "1");
    setEditGrupo(st.grupo || "101");
  };

  const handleSaveStudentGroupChange = async () => {
    if (!editingStudent) return;
    if (!editGrupo.trim()) {
      toast.error("Ingresa el grupo destino del estudiante.");
      return;
    }

    setIsUpdatingStudent(true);
    try {
      const res = await updateStudentAcademicGroup({
        studentId: editingStudent.id,
        carrera: editCarrera,
        semestre: editSemestre,
        grupo: editGrupo.trim(),
      });

      if (!res.ok) {
        toast.error(res.error || "No se pudo cambiar el grupo del estudiante.");
        return;
      }

      toast.success(
        `${editingStudent.nombre} ahora pertenece a ${editCarrera} · ${editSemestre}º Sem · Grupo ${editGrupo.trim()}.`,
      );
      setEditingStudent(null);
      await loadAll();
    } finally {
      setIsUpdatingStudent(false);
    }
  };

  const canalizacionesStats = useMemo(() => {
    return {
      total: canalizaciones.length,
      pendientes: canalizaciones.filter((c) => c.estado === "pendiente").length,
      aceptadas: canalizaciones.filter((c) => c.estado === "aceptada").length,
      completadas: canalizaciones.filter((c) => c.estado === "completada").length,
      rechazadas: canalizaciones.filter((c) => c.estado === "rechazada").length,
    };
  }, [canalizaciones]);

  const handleOpenAddTutor = () => {
    setAddTutorMode("create");
    setNewTutorNombre("");
    setNewTutorEmail("");
    setNewTutorPassword("");
    setNewTutorMatricula("");
    setPromoteUserId(promotableProfiles[0]?.id || "");
    setTutorAssignInitialGroup(true);
    setNewTutorCarrera("PA");
    setNewTutorCustomCarrera("");
    setNewTutorSemestre("1");
    setNewTutorGrupo("PA");
    setShowAddTutorModal(true);
  };

  const handleSubmitAddTutor = async () => {
    const resolvedCarrera =
      newTutorCarrera === "__custom__" ? newTutorCustomCarrera.trim() : newTutorCarrera;
    const resolvedGrupo = newTutorGrupo.trim();

    if (tutorAssignInitialGroup && (!resolvedCarrera || !resolvedGrupo)) {
      toast.error("Indica la carrera/programa y el grupo inicial, o desmarca la casilla.");
      return;
    }

    setIsSavingTutor(true);
    try {
      if (addTutorMode === "create") {
        const res = await createTutorAccount({
          nombre: newTutorNombre,
          email: newTutorEmail,
          password: newTutorPassword,
          matricula: newTutorMatricula,
          carrera: tutorAssignInitialGroup ? resolvedCarrera : undefined,
          semestre: tutorAssignInitialGroup ? newTutorSemestre : undefined,
          grupo: tutorAssignInitialGroup ? resolvedGrupo : undefined,
          periodo: selectedPeriodo,
        });

        if (!res.ok) {
          toast.error(res.error || "No se pudo crear el tutor.");
          return;
        }
        toast.success(`Tutor ${res.tutor?.nombre || newTutorNombre} registrado correctamente.`);
      } else {
        if (!promoteUserId) {
          toast.error("Selecciona un usuario registrado para convertirlo en tutor.");
          return;
        }
        const res = await promoteUserToTutor({
          userId: promoteUserId,
          carrera: tutorAssignInitialGroup ? resolvedCarrera : undefined,
          semestre: tutorAssignInitialGroup ? newTutorSemestre : undefined,
          grupo: tutorAssignInitialGroup ? resolvedGrupo : undefined,
          periodo: selectedPeriodo,
        });

        if (!res.ok) {
          toast.error(res.error || "No se pudo convertir el usuario a tutor.");
          return;
        }
        toast.success("Usuario promovido a rol de tutor correctamente.");
      }

      setShowAddTutorModal(false);
      await loadAll();
    } finally {
      setIsSavingTutor(false);
    }
  };

  const handleOpenQuickAssign = () => {
    const firstAvailableTutor = tutores.find((t) => !activeTutorAssignmentMap.has(t.id));
    setQuickTutorId(firstAvailableTutor?.id || "");
    setQuickCarrera("PA");
    setQuickCustomCarrera("");
    setQuickSemestre(periodoInfo.semestres[0] || "1");
    setQuickGrupo("PA");
    setShowQuickAssignModal(true);
  };

  const handleOpenPromoteDialog = async () => {
    setShowPromoteDialog(true);
    setIsLoadingPreview(true);
    try {
      const preview = await previewStudentSemesterPromotion(selectedPeriodo);
      setPromotionPreview(preview);
    } catch {
      toast.error("No se pudo calcular el avance de semestre para los estudiantes.");
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleConfirmPromoteStudents = async () => {
    setIsPromotingStudents(true);
    try {
      const res = await promoteStudentsToNextSemester(selectedPeriodo);
      if (!res.ok) {
        toast.error(res.error || "No se pudo aplicar el avance de semestre.");
        return;
      }
      toast.success(
        `Se avanzaron ${res.promotedCount} estudiante(s) al siguiente semestre para el periodo ${selectedPeriodo}.`,
      );
      setShowPromoteDialog(false);
      await loadAll();
    } finally {
      setIsPromotingStudents(false);
    }
  };

  const handleSubmitQuickAssign = async () => {
    const resolvedCarrera =
      quickCarrera === "__custom__" ? quickCustomCarrera.trim() : quickCarrera;
    const tutor = tutores.find((t) => t.id === quickTutorId);

    if (!quickTutorId || !resolvedCarrera || !quickGrupo.trim()) {
      toast.error("Selecciona tutor, carrera o programa y grupo.");
      return;
    }

    setIsSavingQuickAssign(true);
    try {
      const res = await assignTutorToGroup({
        tutor_id: quickTutorId,
        tutor_nombre: tutor?.nombre,
        carrera: resolvedCarrera,
        semestre: quickSemestre || "1",
        grupo: quickGrupo.trim(),
        periodo: selectedPeriodo,
      });

      if (!res.ok) {
        toast.error(res.error || "No se pudo asignar el grupo al tutor.");
        return;
      }

      toast.success(
        `${tutor?.nombre || "Tutor"} asignado a ${resolvedCarrera} · Grupo ${quickGrupo.trim()}.`,
      );
      setShowQuickAssignModal(false);
      await loadAll();
    } finally {
      setIsSavingQuickAssign(false);
    }
  };

  const hasProfileBasedTutors = useMemo(
    () =>
      tutores.some(
        (t) => t.carrera && t.carrera !== "Sin asignar" && t.grupo && t.grupo !== "Sin asignar",
      ),
    [tutores],
  );

  const handleSyncTutorsFromProfiles = async () => {
    const candidates = tutores.filter(
      (t) => t.carrera && t.carrera !== "Sin asignar" && t.grupo && t.grupo !== "Sin asignar",
    );
    if (candidates.length === 0) {
      toast.info("Ningún tutor visible tiene carrera y grupo configurados en su perfil.");
      return;
    }

    setIsSyncingFromProfiles(true);
    try {
      let synced = 0;
      let skippedDuplicate = 0;
      let firstError: string | undefined;

      const usedTutorIds = new Set(activePeriodAssignments.map((a) => a.tutor_id));
      const usedGroupKeys = new Set(
        activePeriodAssignments.map(
          (a) => `${a.carrera.trim().toLowerCase()}|${a.grupo.trim().toLowerCase()}`,
        ),
      );

      for (const t of candidates) {
        const semClean = String(t.semestre || "1").replace(/\D/g, "") || "1";
        const careerClean = (t.carrera || TESH_TUTORIAS_CARRERAS[0]).trim();
        const grupoClean = (t.grupo || "101").trim();
        const gKey = `${careerClean.toLowerCase()}|${grupoClean.toLowerCase()}`;

        if (usedTutorIds.has(t.id) || usedGroupKeys.has(gKey)) {
          skippedDuplicate += 1;
          continue;
        }

        const res = await assignTutorToGroup({
          tutor_id: t.id,
          tutor_nombre: t.nombre,
          carrera: careerClean,
          semestre: semClean,
          grupo: grupoClean,
          periodo: selectedPeriodo,
        });
        if (res.ok) {
          synced += 1;
          usedTutorIds.add(t.id);
          usedGroupKeys.add(gKey);
        } else if (!firstError) {
          firstError = res.error;
        }
      }

      if (synced > 0) {
        toast.success(
          `Se sincronizaron ${synced} asignación(es) de tutores hacia el periodo ${selectedPeriodo}.`,
        );
        await loadAll();
      } else if (firstError) {
        toast.error(firstError);
      } else if (skippedDuplicate > 0) {
        toast.info(
          "Los tutores o grupos del perfil ya cuentan con una asignación activa en este periodo (1 tutor por grupo).",
        );
      } else {
        toast.info("Todos los tutores con grupo en su perfil ya están asignados en este periodo.");
      }
    } finally {
      setIsSyncingFromProfiles(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabecera de sección */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#1B198F] dark:text-indigo-300">
            Gestión Tutorial Institucional
          </p>
          <h2 className="font-display text-2xl font-bold text-[#1B198F] dark:text-foreground">
            Asignación de Tutores por Periodo y Recursamiento
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Administra tutores registrados, carreras del TESH, programas especiales (ej. PA),
            semestres y alumnos en recursamiento.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={handleOpenAddTutor}
            className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-bold"
          >
            <UserPlus className="mr-1.5 size-3.5" />
            Agregar Tutor
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleOpenQuickAssign}
            className="rounded-xl border-[#1B198F]/35 text-[#1B198F] dark:text-indigo-300 text-xs font-bold"
          >
            <Plus className="mr-1.5 size-3.5" />
            Asignar grupo / PA
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadAll}
            className="rounded-xl text-xs font-semibold w-fit"
          >
            <RefreshCw className={`mr-1.5 size-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Actualizar datos
          </Button>
        </div>
      </div>

      {/* Diagnóstico RLS cuando Supabase solo permite ver 1 fila (la propia) */}
      {rlsBlockedSuspected && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="size-4.5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">
                Supabase solo está devolviendo tu propio perfil (política RLS activa en{" "}
                <code className="font-mono">public.profiles</code>).
              </p>
              <p className="text-[11px] opacity-90">
                Para ver a los tutores, psicólogos y estudiantes reales ya registrados en tu base de
                datos, ejecuta el script{" "}
                <code className="font-mono font-semibold">
                  supabase/fix_rls_and_connections.sql
                </code>{" "}
                en el SQL Editor de Supabase y luego presiona &quot;Actualizar datos&quot;.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={loadAll}
            className="rounded-xl border-amber-400 bg-white/80 text-amber-900 hover:bg-white dark:bg-amber-900/40 dark:text-amber-100 text-xs font-bold shrink-0"
          >
            <RefreshCw className={`mr-1.5 size-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Reintentar lectura
          </Button>
        </div>
      )}

      {/* Pestañas del módulo (cuando no se ocultan desde el sidebar del Coordinador) */}
      {!hideInternalTabs && (
        <div
          role="tablist"
          aria-label="Secciones de gestión tutorial"
          className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "asignaciones"}
            onClick={() => setActiveTab("asignaciones")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
              activeTab === "asignaciones"
                ? "border-[#1B198F] bg-[#1B198F] text-white"
                : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <CalendarRange className="size-3.5" />
            Asignaciones por periodo
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "estudiantes"}
            onClick={() => setActiveTab("estudiantes")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
              activeTab === "estudiantes"
                ? "border-[#1B198F] bg-[#1B198F] text-white"
                : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <Users className="size-3.5" />
            Estudiantes
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                activeTab === "estudiantes"
                  ? "bg-white/20 text-white"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {estudiantes.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "canalizaciones"}
            onClick={() => setActiveTab("canalizaciones")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
              activeTab === "canalizaciones"
                ? "border-[#1B198F] bg-[#1B198F] text-white"
                : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50"
            }`}
          >
            <ClipboardList className="size-3.5" />
            Canalizaciones
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] ${
                activeTab === "canalizaciones"
                  ? "bg-white/20 text-white"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {canalizaciones.length}
            </span>
          </button>
        </div>
      )}

      {activeTab === "asignaciones" && (
        <div className="space-y-6">
          {/* 1. BARRA SUPERIOR: SELECTOR DE PERIODO Y ACCIONES RÁPIDAS */}
          <section className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1.5 min-w-48">
                  <Label htmlFor="directivo-periodo-select" className="text-xs font-bold">
                    Periodo académico
                  </Label>
                  <select
                    id="directivo-periodo-select"
                    value={selectedPeriodo}
                    onChange={(e) => setSelectedPeriodo(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs sm:text-sm font-bold text-[#1B198F] dark:text-foreground focus:border-[#1B198F] focus:outline-none"
                  >
                    {availablePeriodos.map((p) => (
                      <option key={p} value={p}>
                        Periodo {p}
                      </option>
                    ))}
                  </select>
                </div>

                {!showCustomPeriodo ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowCustomPeriodo(true)}
                    className="rounded-xl text-xs font-semibold h-9.5"
                  >
                    <Plus className="mr-1.5 size-3.5" />
                    Otro periodo
                  </Button>
                ) : (
                  <div className="flex items-center gap-2">
                    <Input
                      value={customPeriodoInput}
                      onChange={(e) => setCustomPeriodoInput(e.target.value)}
                      placeholder="Ej. 2028-1"
                      className="w-28 rounded-xl text-xs h-9.5"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleAddCustomPeriodo}
                      className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs h-9.5"
                    >
                      Aplicar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowCustomPeriodo(false)}
                      className="rounded-xl text-xs h-9.5"
                    >
                      Cancelar
                    </Button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isCopyingPeriod}
                  onClick={handleCopyFromPreviousPeriod}
                  className="rounded-xl border-[#1B198F]/35 text-[#1B198F] dark:text-indigo-300 hover:bg-[#1B198F]/10 text-xs font-bold h-9.5"
                >
                  <Copy className="mr-1.5 size-3.5" />
                  {isCopyingPeriod
                    ? "Copiando..."
                    : `Copiar del periodo anterior (${previousPeriodo})`}
                </Button>

                <Button
                  type="button"
                  onClick={() => setShowBulkGrid((prev) => !prev)}
                  className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-bold h-9.5"
                >
                  <Grid3X3 className="mr-1.5 size-3.5" />
                  {showBulkGrid ? "Ocultar grilla masiva" : "Abrir asignación masiva"}
                </Button>
              </div>
            </div>

            {/* Resumen del periodo y tutores disponibles */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/60">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge
                  variant="outline"
                  className="border-[#1B198F]/30 bg-[#1B198F]/10 text-[#1B198F] dark:text-indigo-300 font-bold"
                >
                  {activePeriodAssignments.length} activas en {selectedPeriodo}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-indigo-200 bg-indigo-50/70 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200 font-semibold"
                >
                  {periodoInfo.monthsLabel} · {periodoInfo.label}
                </Badge>
                <Badge variant="outline" className="font-semibold text-muted-foreground">
                  {tutores.length} tutores con rol=&apos;tutor&apos;
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleOpenPromoteDialog}
                  className="rounded-xl border-emerald-500/40 bg-emerald-50/60 text-emerald-800 hover:bg-emerald-100/70 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300 text-xs font-bold h-7.5"
                >
                  <GraduationCap className="mr-1.5 size-3.5" />
                  Avanzar semestre de alumnos ({selectedPeriodo})
                </Button>
                {previousPeriodHasAssignments && (
                  <span className="text-[11px] text-muted-foreground">
                    Al copiar o guardar nuevas asignaciones, las del periodo anterior se marcan
                    automáticamente como inactivas.
                  </span>
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInactiveRows}
                  onChange={(e) => setShowInactiveRows(e.target.checked)}
                  className="rounded border-border accent-[#1B198F]"
                />
                Mostrar inactivas
              </label>
            </div>

            {/* Tabla de asignaciones del periodo */}
            {visiblePeriodAssignments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 p-8 text-center space-y-4">
                <div>
                  <p className="text-sm font-bold text-foreground">
                    No hay asignaciones activas registradas para el periodo {selectedPeriodo}.
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Puedes inicializar todas las carreras y grupos en la grilla masiva o copiar la
                    plantilla del periodo anterior ({previousPeriodo}).
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <Button
                    type="button"
                    onClick={handleOpenCreateFromScratch}
                    className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-bold h-9.5"
                  >
                    <Plus className="mr-1.5 size-3.5" />
                    Crear asignaciones desde cero
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isCopyingPeriod || !previousPeriodHasAssignments}
                    onClick={handleCopyFromPreviousPeriod}
                    className="rounded-xl border-[#1B198F]/35 text-[#1B198F] dark:text-indigo-300 text-xs font-bold h-9.5"
                  >
                    <Copy className="mr-1.5 size-3.5" />
                    Copiar del periodo anterior ({previousPeriodo})
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead className="text-xs font-bold">Carrera</TableHead>
                      <TableHead className="text-xs font-bold">Semestre</TableHead>
                      <TableHead className="text-xs font-bold">Grupo</TableHead>
                      <TableHead className="text-xs font-bold">Tutor asignado</TableHead>
                      <TableHead className="text-xs font-bold">Estado</TableHead>
                      <TableHead className="text-xs font-bold text-right">Acción</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visiblePeriodAssignments.map((asig) => {
                      const isActive = asig.activo !== false;
                      return (
                        <TableRow key={asig.id} className={!isActive ? "opacity-60" : undefined}>
                          <TableCell className="text-xs font-semibold text-foreground">
                            {asig.carrera}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {asig.semestre}º Semestre
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className="border-[#1B198F]/30 bg-[#1B198F]/10 text-[#1B198F] dark:text-indigo-300 text-xs font-bold"
                            >
                              {asig.grupo}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <select
                              aria-label={`Cambiar tutor para ${asig.carrera} grupo ${asig.grupo}`}
                              value={asig.tutor_id}
                              disabled={!isActive}
                              onChange={(e) => handleInlineTutorChange(asig, e.target.value)}
                              className="max-w-60 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none disabled:opacity-60"
                            >
                              {!tutores.some((t) => t.id === asig.tutor_id) && (
                                <option value={asig.tutor_id}>
                                  {asig.tutor_nombre || asig.tutor_id}
                                </option>
                              )}
                              {tutores.map((t) => {
                                const assignedElsewhere = activePeriodAssignments.find(
                                  (other) => other.tutor_id === t.id && other.id !== asig.id,
                                );
                                const isBlocked = Boolean(
                                  assignedElsewhere && t.id !== asig.tutor_id,
                                );
                                return (
                                  <option key={t.id} value={t.id} disabled={isBlocked}>
                                    {t.nombre}
                                    {isBlocked && assignedElsewhere
                                      ? ` — Ya asignado a ${assignedElsewhere.grupo} (${assignedElsewhere.carrera})`
                                      : ""}
                                  </option>
                                );
                              })}
                            </select>
                          </TableCell>
                          <TableCell>
                            {isActive ? (
                              <Badge
                                variant="outline"
                                className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 text-[11px] font-bold"
                              >
                                Activa
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="border-slate-200 bg-slate-100 text-slate-600 dark:bg-slate-900 dark:text-slate-400 text-[11px] font-semibold"
                              >
                                Inactiva
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleToggleAssignmentActive(asig)}
                              className="rounded-lg text-xs font-semibold h-8"
                            >
                              {isActive ? "Desactivar" : "Reactivar"}
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>

          {/* 2. GRILLA DE ASIGNACIÓN MASIVA */}
          {showBulkGrid && (
            <section
              id="asignacion-masiva-grid"
              className="rounded-2xl border border-border bg-card p-5 space-y-4"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-start sm:items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-xl bg-[#1B198F]/10 text-[#1B198F] dark:text-indigo-300 shrink-0">
                    <Grid3X3 className="size-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-foreground">
                      Asignación Masiva por Carrera, Semestre y Grupo ({selectedPeriodo})
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {periodoInfo.monthsLabel} · {periodoInfo.label}. Regla institucional: cada
                      tutor solo puede asignarse a un grupo por periodo.
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  disabled={isSavingBulk || selectedGridEntries.length === 0}
                  onClick={handleSaveBulkAssignments}
                  className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-bold h-10 shrink-0"
                >
                  <Save className="mr-1.5 size-4" />
                  {isSavingBulk
                    ? "Guardando asignaciones..."
                    : `Guardar todas las asignaciones (${selectedGridEntries.length})`}
                </Button>
              </div>

              {/* Tutores disponibles */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/20 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
                    Tutores disponibles ({tutores.length}):
                  </span>
                  {tutores.length === 0 ? (
                    <span className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                      Aún no hay cuentas con rol &apos;tutor&apos; visibles. Agrega o promueve un
                      tutor con el botón &quot;Agregar Tutor&quot;.
                    </span>
                  ) : (
                    tutores.map((t) => (
                      <span
                        key={t.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs"
                      >
                        <UserCheck className="size-3 text-[#1B198F] dark:text-indigo-300" />
                        <span className="font-semibold text-foreground">{t.nombre}</span>
                        {(t.carrera || t.grupo) && (
                          <span className="text-[10px] text-muted-foreground">
                            · {[t.carrera, t.grupo].filter(Boolean).join(" ")}
                          </span>
                        )}
                      </span>
                    ))
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasProfileBasedTutors && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSyncingFromProfiles}
                      onClick={handleSyncTutorsFromProfiles}
                      className="rounded-lg text-xs font-semibold h-7.5 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                    >
                      <RefreshCw
                        className={`mr-1 size-3 ${isSyncingFromProfiles ? "animate-spin" : ""}`}
                      />
                      {isSyncingFromProfiles ? "Sincronizando..." : "Sincronizar desde perfiles"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleOpenAddTutor}
                    className="rounded-lg text-xs font-semibold h-7.5 border-[#1B198F]/30 text-[#1B198F] dark:text-indigo-300"
                  >
                    <UserPlus className="mr-1 size-3" />
                    Agregar Tutor
                  </Button>
                </div>
              </div>

              {/* Controles de la grilla */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="grid-filter-career" className="text-xs font-bold">
                    Filtrar por carrera
                  </Label>
                  <select
                    id="grid-filter-career"
                    value={gridCareerFilter}
                    onChange={(e) => setGridCareerFilter(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                  >
                    <option value="all">Todas las carreras ({dynamicCareers.length})</option>
                    {dynamicCareers.map((career) => (
                      <option key={career} value={career}>
                        {career}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="grid-filter-semester" className="text-xs font-bold">
                    Filtrar por semestre
                  </Label>
                  <select
                    id="grid-filter-semester"
                    value={gridSemesterFilter}
                    onChange={(e) => setGridSemesterFilter(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                  >
                    <option value="all">
                      {gridOnlyPeriodParity && periodoInfo.parity !== "todos"
                        ? `Semestres del periodo (${periodoInfo.semestres.map((s) => `${s}º`).join(", ")})`
                        : "Todos los semestres (1º–9º)"}
                    </option>
                    {(gridOnlyPeriodParity && periodoInfo.parity !== "todos"
                      ? periodoInfo.semestres
                      : SEMESTRES
                    ).map((s) => (
                      <option key={s} value={s}>
                        {s}º Semestre
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="grid-groups-count" className="text-xs font-bold">
                    Grupos por semestre
                  </Label>
                  <select
                    id="grid-groups-count"
                    value={groupsPerSemester}
                    onChange={(e) => setGroupsPerSemester(Number(e.target.value) as 1 | 2 | 3)}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                  >
                    <option value={1}>1 grupo por semestre (ej. 101)</option>
                    <option value={2}>2 grupos por semestre (ej. 101, 102)</option>
                    <option value={3}>3 grupos por semestre (ej. 101, 102, 103)</option>
                  </select>
                </div>

                <div className="flex flex-col justify-end gap-1.5 pb-1">
                  {periodoInfo.parity !== "todos" && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={gridOnlyPeriodParity}
                        onChange={(e) => setGridOnlyPeriodParity(e.target.checked)}
                        className="rounded border-border accent-[#1B198F]"
                      />
                      Solo semestres del periodo (
                      {periodoInfo.parity === "par" ? "Pares" : "Impares"})
                    </label>
                  )}
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={gridOnlyUnassigned}
                      onChange={(e) => setGridOnlyUnassigned(e.target.checked)}
                      className="rounded border-border accent-[#1B198F]"
                    />
                    Mostrar solo grupos sin tutor
                  </label>
                </div>
              </div>

              {/* Grilla de combinaciones Carrera + Semestre + Grupo -> Dropdown Tutor */}
              <div className="rounded-xl border border-border overflow-x-auto max-h-[540px] overflow-y-auto">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-muted/95 backdrop-blur-xs">
                    <TableRow>
                      <TableHead className="text-xs font-bold">Carrera</TableHead>
                      <TableHead className="text-xs font-bold w-28">Semestre</TableHead>
                      <TableHead className="text-xs font-bold w-24">Grupo</TableHead>
                      <TableHead className="text-xs font-bold min-w-64">
                        Tutor asignado (rol = &apos;tutor&apos;)
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredGridRows.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={4}
                          className="text-center py-8 text-xs text-muted-foreground"
                        >
                          No hay combinaciones que coincidan con los filtros seleccionados.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredGridRows.map((row) => {
                        const selectedTutorId = gridSelections[row.key] || "";
                        return (
                          <TableRow
                            key={row.key}
                            className={selectedTutorId ? "bg-[#1B198F]/[0.03]" : undefined}
                          >
                            <TableCell className="text-xs font-semibold text-foreground">
                              {row.carrera}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {row.semestre}º Semestre
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className="border-[#1B198F]/30 bg-[#1B198F]/10 text-[#1B198F] dark:text-indigo-300 text-xs font-bold"
                              >
                                {row.grupo}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <select
                                aria-label={`Tutor para ${row.carrera} ${row.semestre} semestre grupo ${row.grupo}`}
                                value={selectedTutorId}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val) {
                                    const usedElsewhere = gridTutorUsedMap.get(val);
                                    if (usedElsewhere && usedElsewhere.rowKey !== row.key) {
                                      toast.error(
                                        `Ese tutor ya está asignado a ${usedElsewhere.label}. Quítalo de allá primero.`,
                                      );
                                      return;
                                    }
                                  }
                                  setGridSelections((prev) => {
                                    const next = { ...prev };
                                    if (!val) {
                                      delete next[row.key];
                                    } else {
                                      next[row.key] = val;
                                    }
                                    return next;
                                  });
                                }}
                                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                              >
                                <option value="">— Sin tutor asignado —</option>
                                {tutores.map((t) => {
                                  const usedEntry = gridTutorUsedMap.get(t.id);
                                  const isUsedElsewhere = Boolean(
                                    usedEntry && usedEntry.rowKey !== row.key,
                                  );
                                  const outsideActive = activeTutorAssignmentMap.get(t.id);
                                  const outsideKey = outsideActive
                                    ? makeGridKey(
                                        outsideActive.carrera,
                                        String(outsideActive.semestre || "1").replace(/\D/g, "") ||
                                          "1",
                                        outsideActive.grupo,
                                      )
                                    : "";
                                  const isOutsideBlocked =
                                    !isUsedElsewhere &&
                                    Boolean(
                                      outsideActive &&
                                      outsideKey !== row.key &&
                                      t.id !== selectedTutorId,
                                    );
                                  const disabled = isUsedElsewhere || isOutsideBlocked;
                                  return (
                                    <option key={t.id} value={t.id} disabled={disabled}>
                                      {t.nombre} {t.matricula ? `(${t.matricula})` : ""}
                                      {isUsedElsewhere && usedEntry
                                        ? ` — Ya en ${usedEntry.label}`
                                        : isOutsideBlocked && outsideActive
                                          ? ` — Ya en ${outsideActive.grupo}`
                                          : ""}
                                    </option>
                                  );
                                })}
                              </select>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border/60">
                <p className="text-xs text-muted-foreground">
                  Mostrando {filteredGridRows.length} de {allGridRows.length} grupos totales •{" "}
                  <strong className="text-foreground">
                    {selectedGridEntries.length} grupo(s) con tutor seleccionado
                  </strong>
                </p>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setGridSelections({})}
                    className="rounded-xl text-xs font-semibold h-9"
                  >
                    Limpiar selección
                  </Button>
                  <Button
                    type="button"
                    disabled={isSavingBulk || selectedGridEntries.length === 0}
                    onClick={handleSaveBulkAssignments}
                    className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-bold h-9"
                  >
                    <CheckCircle2 className="mr-1.5 size-3.5" />
                    {isSavingBulk ? "Guardando..." : "Guardar todas las asignaciones"}
                  </Button>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {activeTab === "estudiantes" && (
        /* 4. GESTIÓN DE ESTUDIANTES QUE RECURSAN */
        <section className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5">
              <div className="grid size-9 place-items-center rounded-xl bg-[#1B198F]/10 text-[#1B198F] dark:text-indigo-300 shrink-0">
                <ArrowRightLeft className="size-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Gestión de Estudiantes, Avance de Semestre y Recursamiento
                </h3>
                <p className="text-xs text-muted-foreground">
                  Avanza automáticamente los semestres al iniciar periodo ({periodoInfo.monthsLabel}
                  ) o reubica manualmente a un estudiante que recursa con &quot;Cambiar grupo&quot;.
                </p>
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={handleOpenPromoteDialog}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold h-9 shrink-0"
            >
              <GraduationCap className="mr-1.5 size-4" />
              Avanzar semestre ({selectedPeriodo})
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <Input
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Buscar estudiante por nombre o matrícula..."
                className="pl-9 rounded-xl text-xs h-10"
              />
            </div>

            <select
              aria-label="Filtrar estudiantes por carrera"
              value={studentCareerFilter}
              onChange={(e) => setStudentCareerFilter(e.target.value)}
              className="rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none h-10"
            >
              <option value="all">Todas las carreras</option>
              {dynamicCareers.map((career) => (
                <option key={career} value={career}>
                  {career}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="text-xs font-bold">Nombre completo</TableHead>
                  <TableHead className="text-xs font-bold">Matrícula</TableHead>
                  <TableHead className="text-xs font-bold">Carrera actual</TableHead>
                  <TableHead className="text-xs font-bold">Semestre</TableHead>
                  <TableHead className="text-xs font-bold">Grupo</TableHead>
                  <TableHead className="text-xs font-bold text-right">Acción</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredEstudiantes.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="text-center py-8 text-xs text-muted-foreground"
                    >
                      No se encontraron estudiantes con ese nombre o matrícula.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredEstudiantes.map((st) => (
                    <TableRow key={st.id}>
                      <TableCell className="text-xs sm:text-sm font-semibold text-foreground">
                        {st.nombre}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold text-foreground/85">
                        {st.matricula}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{st.carrera}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {st.semestre}º Semestre
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className="border-[#1B198F]/30 bg-[#1B198F]/10 text-[#1B198F] dark:text-indigo-300 text-xs font-bold"
                        >
                          {st.grupo}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleOpenEditStudent(st)}
                          className="rounded-lg bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-semibold h-8"
                        >
                          <ArrowRightLeft className="mr-1.5 size-3.5" />
                          Cambiar grupo
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      {activeTab === "canalizaciones" && (
        /* Vista agregada de todas las canalizaciones del sistema (sin datos clínicos: solo estudiante, tutor, estado, fecha) */
        <section className="rounded-2xl border border-border bg-card p-5 space-y-5">
          <div className="flex items-center gap-2.5">
            <div className="grid size-9 place-items-center rounded-xl bg-[#1B198F]/10 text-[#1B198F] dark:text-indigo-300">
              <ClipboardList className="size-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">
                Canalizaciones del Sistema (Seguimiento Administrativo)
              </h3>
              <p className="text-xs text-muted-foreground">
                Control operativo del flujo tutor → psicología sin datos clínicos, folios ni motivos
                confidenciales.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl border border-border bg-muted/20 p-3.5">
              <span className="text-[11px] font-bold uppercase text-muted-foreground">Total</span>
              <p className="font-numeric text-2xl font-bold text-[#1B198F] dark:text-foreground mt-1">
                {canalizacionesStats.total}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20 p-3.5">
              <span className="text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">
                Pendientes
              </span>
              <p className="font-numeric text-2xl font-bold text-amber-700 dark:text-amber-300 mt-1">
                {canalizacionesStats.pendientes}
              </p>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 dark:border-blue-900/50 dark:bg-blue-950/20 p-3.5">
              <span className="text-[11px] font-bold uppercase text-blue-700 dark:text-blue-300">
                Aceptadas
              </span>
              <p className="font-numeric text-2xl font-bold text-blue-700 dark:text-blue-300 mt-1">
                {canalizacionesStats.aceptadas}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20 p-3.5">
              <span className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                Completadas
              </span>
              <p className="font-numeric text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                {canalizacionesStats.completadas}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1 rounded-xl border border-rose-200 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20 p-3.5">
              <span className="text-[11px] font-bold uppercase text-rose-700 dark:text-rose-300">
                Rechazadas
              </span>
              <p className="font-numeric text-2xl font-bold text-rose-700 dark:text-rose-300 mt-1">
                {canalizacionesStats.rechazadas}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="text-xs font-bold">Estudiante</TableHead>
                  <TableHead className="text-xs font-bold">Tutor</TableHead>
                  <TableHead className="text-xs font-bold">Estado</TableHead>
                  <TableHead className="text-xs font-bold">Fecha</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {canalizaciones.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="text-center py-6 text-xs text-muted-foreground"
                    >
                      No existen canalizaciones registradas en el sistema.
                    </TableCell>
                  </TableRow>
                ) : (
                  canalizaciones.map((c) => {
                    const est = ESTADO_BADGE[c.estado] || ESTADO_BADGE.pendiente;
                    return (
                      <TableRow key={c.id}>
                        <TableCell className="text-xs font-semibold text-foreground">
                          {c.estudiante_nombre || "Estudiante"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {c.tutor_nombre || "Tutor TESH"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={`${est.cls} text-[11px] font-bold`}>
                            {est.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {formatFecha(c.created_at)}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      {/* Modal para cambiar carrera, semestre y grupo de un estudiante que recursa */}
      <Dialog
        open={Boolean(editingStudent)}
        onOpenChange={(open) => {
          if (!open && !isUpdatingStudent) setEditingStudent(null);
        }}
      >
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#1B198F] dark:text-foreground">
              Actualizar Grupo por Recursamiento
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {editingStudent
                ? `Reasigna a ${editingStudent.nombre} (${editingStudent.matricula}). Dejará de aparecer en su grupo anterior automáticamente.`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {editingStudent && (
            <div className="space-y-4 py-2">
              <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs space-y-1">
                <p className="font-bold text-foreground">{editingStudent.nombre}</p>
                <p className="text-muted-foreground">
                  Actual: {editingStudent.carrera} · {editingStudent.semestre}º Sem · Grupo{" "}
                  {editingStudent.grupo}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="recursamiento-carrera" className="text-xs font-bold">
                  Nueva carrera
                </Label>
                <select
                  id="recursamiento-carrera"
                  value={editCarrera}
                  onChange={(e) => setEditCarrera(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs sm:text-sm font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                >
                  {!dynamicCareers.includes(editCarrera) && (
                    <option value={editCarrera}>{editCarrera}</option>
                  )}
                  <option value="PA">PA (Programa Académico / Propedéutico)</option>
                  {dynamicCareers
                    .filter((c) => c !== "PA")
                    .map((career) => (
                      <option key={career} value={career}>
                        {career}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="recursamiento-semestre" className="text-xs font-bold">
                    Nuevo semestre
                  </Label>
                  <select
                    id="recursamiento-semestre"
                    value={editSemestre}
                    onChange={(e) => {
                      const nextSem = e.target.value;
                      setEditSemestre(nextSem);
                      // Sugerir grupo acorde si tenía formato N01/N02/N03
                      const suffixMatch = editGrupo.match(/^\d(\d{2})$/);
                      if (suffixMatch) {
                        setEditGrupo(`${nextSem}${suffixMatch[1]}`);
                      }
                    }}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs sm:text-sm font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                  >
                    {SEMESTRES.map((s) => (
                      <option key={s} value={s}>
                        {s}º Semestre
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="recursamiento-grupo" className="text-xs font-bold">
                    Nuevo grupo
                  </Label>
                  <Input
                    id="recursamiento-grupo"
                    value={editGrupo}
                    onChange={(e) => setEditGrupo(e.target.value)}
                    placeholder={`Ej. ${editSemestre}01 o PA`}
                    className="rounded-xl text-xs sm:text-sm font-semibold h-9.5"
                  />
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isUpdatingStudent}
              onClick={() => setEditingStudent(null)}
              className="rounded-xl text-xs font-semibold"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={isUpdatingStudent || !editGrupo.trim()}
              onClick={handleSaveStudentGroupChange}
              className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-bold"
            >
              <Save className="mr-1.5 size-3.5" />
              {isUpdatingStudent ? "Guardando..." : "Guardar cambio de grupo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Agregar o Promover Tutor */}
      <Dialog
        open={showAddTutorModal}
        onOpenChange={(open) => {
          if (!open && !isSavingTutor) setShowAddTutorModal(false);
        }}
      >
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#1B198F] dark:text-foreground">
              Agregar Tutor al Sistema
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Registra una cuenta nueva con rol=&apos;tutor&apos; o convierte un usuario existente
              de Supabase, y opcionalmente asígnalo a un grupo o programa (ej. PA).
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-1">
            <button
              type="button"
              onClick={() => setAddTutorMode("create")}
              className={`rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                addTutorMode === "create"
                  ? "bg-[#1B198F] text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Crear nueva cuenta
            </button>
            <button
              type="button"
              onClick={() => setAddTutorMode("promote")}
              className={`rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                addTutorMode === "promote"
                  ? "bg-[#1B198F] text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Convertir usuario existente
            </button>
          </div>

          <div className="space-y-4 py-1">
            {addTutorMode === "create" ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-tutor-nombre" className="text-xs font-bold">
                      Nombre completo <span className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="new-tutor-nombre"
                      value={newTutorNombre}
                      onChange={(e) => setNewTutorNombre(e.target.value)}
                      placeholder="Ej. Mtro. Juan Pérez"
                      className="rounded-xl text-xs h-9.5"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-tutor-matricula" className="text-xs font-bold">
                      Clave / Matrícula
                    </Label>
                    <Input
                      id="new-tutor-matricula"
                      value={newTutorMatricula}
                      onChange={(e) => setNewTutorMatricula(e.target.value)}
                      placeholder="Ej. TUT-2026"
                      className="rounded-xl text-xs h-9.5"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-tutor-email" className="text-xs font-bold">
                      Correo institucional <span className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="new-tutor-email"
                      type="email"
                      value={newTutorEmail}
                      onChange={(e) => setNewTutorEmail(e.target.value)}
                      placeholder="tutor@tesh.mx"
                      className="rounded-xl text-xs h-9.5"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-tutor-password" className="text-xs font-bold">
                      Contraseña temporal <span className="text-rose-600">*</span>
                    </Label>
                    <Input
                      id="new-tutor-password"
                      type="password"
                      value={newTutorPassword}
                      onChange={(e) => setNewTutorPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      className="rounded-xl text-xs h-9.5"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="promote-user-select" className="text-xs font-bold">
                  Selecciona una cuenta registrada en Supabase
                </Label>
                <select
                  id="promote-user-select"
                  value={promoteUserId}
                  onChange={(e) => setPromoteUserId(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                >
                  <option value="">— Selecciona un usuario —</option>
                  {promotableProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} ({p.rol || "estudiante"}
                      {p.matricula ? ` · ${p.matricula}` : ""})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={tutorAssignInitialGroup}
                  onChange={(e) => setTutorAssignInitialGroup(e.target.checked)}
                  className="rounded border-border accent-[#1B198F]"
                />
                Asignar grupo / programa de inmediato ({selectedPeriodo})
              </label>

              {tutorAssignInitialGroup && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="add-tutor-carrera" className="text-xs font-semibold">
                      Carrera o programa
                    </Label>
                    <select
                      id="add-tutor-carrera"
                      value={newTutorCarrera}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewTutorCarrera(val);
                        if (val === "PA") {
                          setNewTutorGrupo("PA");
                        }
                      }}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                    >
                      <option value="PA">PA (Programa Académico / Propedéutico)</option>
                      {dynamicCareers
                        .filter((c) => c !== "PA")
                        .map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      <option value="__custom__">Otra carrera o programa...</option>
                    </select>
                  </div>

                  {newTutorCarrera === "__custom__" && (
                    <Input
                      value={newTutorCustomCarrera}
                      onChange={(e) => setNewTutorCustomCarrera(e.target.value)}
                      placeholder="Escribe la carrera o programa (ej. PA)"
                      className="rounded-xl text-xs h-9"
                    />
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="add-tutor-semestre" className="text-xs font-semibold">
                        Semestre
                      </Label>
                      <select
                        id="add-tutor-semestre"
                        value={newTutorSemestre}
                        onChange={(e) => setNewTutorSemestre(e.target.value)}
                        className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                      >
                        {SEMESTRES.map((s) => (
                          <option key={s} value={s}>
                            {s}º Semestre
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="add-tutor-grupo" className="text-xs font-semibold">
                        Grupo
                      </Label>
                      <Input
                        id="add-tutor-grupo"
                        value={newTutorGrupo}
                        onChange={(e) => setNewTutorGrupo(e.target.value)}
                        placeholder="Ej. PA o 501"
                        className="rounded-xl text-xs h-9"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSavingTutor}
              onClick={() => setShowAddTutorModal(false)}
              className="rounded-xl text-xs font-semibold"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={isSavingTutor}
              onClick={handleSubmitAddTutor}
              className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-bold"
            >
              <UserPlus className="mr-1.5 size-3.5" />
              {isSavingTutor ? "Guardando..." : "Guardar tutor"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Asignar Grupo o Programa (ej. PA) directamente a un Tutor */}
      <Dialog
        open={showQuickAssignModal}
        onOpenChange={(open) => {
          if (!open && !isSavingQuickAssign) setShowQuickAssignModal(false);
        }}
      >
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#1B198F] dark:text-foreground">
              Asignar Tutor a Grupo o Programa
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Asigna directamente un tutor a cualquier grupo semestral o programa especial como PA
              para el periodo {selectedPeriodo}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="quick-tutor-select" className="text-xs font-bold">
                Tutor (1 grupo activo por periodo)
              </Label>
              <select
                id="quick-tutor-select"
                value={quickTutorId}
                onChange={(e) => setQuickTutorId(e.target.value)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs sm:text-sm font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
              >
                <option value="">— Selecciona un tutor disponible —</option>
                {tutores.map((t) => {
                  const existingAsig = activeTutorAssignmentMap.get(t.id);
                  return (
                    <option key={t.id} value={t.id} disabled={Boolean(existingAsig)}>
                      {t.nombre} {t.matricula ? `(${t.matricula})` : ""}
                      {existingAsig
                        ? ` — Ya asignado a ${existingAsig.grupo} (${existingAsig.carrera})`
                        : ""}
                    </option>
                  );
                })}
              </select>
              {tutores.length > 0 && tutores.every((t) => activeTutorAssignmentMap.has(t.id)) && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                  Todos los tutores ya tienen un grupo activo en {selectedPeriodo}. Desactiva uno en
                  la tabla superior o agrega un tutor nuevo si necesitas cubrir otro grupo.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="quick-carrera-select" className="text-xs font-bold">
                Carrera o programa
              </Label>
              <select
                id="quick-carrera-select"
                value={quickCarrera}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuickCarrera(val);
                  if (val === "PA") setQuickGrupo("PA");
                }}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs sm:text-sm font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
              >
                <option value="PA">PA (Programa Académico / Propedéutico)</option>
                {dynamicCareers
                  .filter((c) => c !== "PA")
                  .map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                <option value="__custom__">Otra carrera o programa...</option>
              </select>
            </div>

            {quickCarrera === "__custom__" && (
              <Input
                value={quickCustomCarrera}
                onChange={(e) => setQuickCustomCarrera(e.target.value)}
                placeholder="Nombre de la carrera o programa"
                className="rounded-xl text-xs h-9.5"
              />
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="quick-semestre-select" className="text-xs font-bold">
                  Semestre
                </Label>
                <select
                  id="quick-semestre-select"
                  value={quickSemestre}
                  onChange={(e) => setQuickSemestre(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs sm:text-sm font-semibold text-foreground focus:border-[#1B198F] focus:outline-none"
                >
                  {SEMESTRES.map((s) => (
                    <option key={s} value={s}>
                      {s}º Semestre
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="quick-grupo-input" className="text-xs font-bold">
                  Grupo
                </Label>
                <Input
                  id="quick-grupo-input"
                  value={quickGrupo}
                  onChange={(e) => setQuickGrupo(e.target.value)}
                  placeholder="Ej. PA o 501"
                  className="rounded-xl text-xs sm:text-sm font-semibold h-9.5"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSavingQuickAssign}
              onClick={() => setShowQuickAssignModal(false)}
              className="rounded-xl text-xs font-semibold"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={isSavingQuickAssign || !quickTutorId || !quickGrupo.trim()}
              onClick={handleSubmitQuickAssign}
              className="rounded-xl bg-[#1B198F] hover:bg-[#1B198F]/90 text-white text-xs font-bold"
            >
              <Save className="mr-1.5 size-3.5" />
              {isSavingQuickAssign ? "Asignando..." : "Guardar asignación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Avanzar semestre y grupo de estudiantes según paridad del periodo */}
      <Dialog
        open={showPromoteDialog}
        onOpenChange={(open) => {
          if (!open && !isPromotingStudents) setShowPromoteDialog(false);
        }}
      >
        <DialogContent className="sm:max-w-xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#1B198F] dark:text-foreground flex items-center gap-2">
              <GraduationCap className="size-4.5 text-emerald-600" />
              Avanzar Semestre y Grupo — Periodo {selectedPeriodo}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {periodoInfo.monthsLabel} · {periodoInfo.label}. Se actualiza automáticamente semestre
              +1 y el prefijo del grupo (ej. 101 → 201, 302 → 402) solo en alumnos cuyo semestre
              actual corresponda al periodo anterior.
            </DialogDescription>
          </DialogHeader>

          {isLoadingPreview ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              Calculando vista previa de estudiantes elegibles...
            </div>
          ) : promotionPreview ? (
            <div className="space-y-4 py-1">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30 p-3">
                  <span className="font-bold text-emerald-800 dark:text-emerald-300">
                    {promotionPreview.eligibleItems.length} estudiante(s) a avanzar
                  </span>
                  <p className="text-[11px] text-emerald-700/80 dark:text-emerald-200/80 mt-0.5">
                    Pasarán al siguiente semestre y grupo.
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/30 p-3">
                  <span className="font-bold text-foreground">
                    {promotionPreview.skippedItems.length} sin cambios
                  </span>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Ya están en la paridad destino, cursan 9º o pertenecen a PA.
                  </p>
                </div>
              </div>

              {promotionPreview.eligibleItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-muted/20 p-5 text-center text-xs text-muted-foreground">
                  Todos los estudiantes ya están actualizados para{" "}
                  <strong>{selectedPeriodo}</strong> ({periodoInfo.label}), o pertenecen a 9º / PA.
                  Si cambias el selector superior a otro periodo (ej. 2027-1), podrás avanzar los
                  grupos correspondientes.
                </div>
              ) : (
                <div className="rounded-xl border border-border max-h-64 overflow-y-auto">
                  <Table>
                    <TableHeader className="sticky top-0 bg-muted/90 backdrop-blur-xs">
                      <TableRow>
                        <TableHead className="text-xs font-bold">Estudiante</TableHead>
                        <TableHead className="text-xs font-bold">Actual</TableHead>
                        <TableHead className="text-xs font-bold">Nuevo</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {promotionPreview.eligibleItems.map((item) => (
                        <TableRow key={item.studentId}>
                          <TableCell className="text-xs font-semibold text-foreground">
                            <div>{item.nombre}</div>
                            <div className="text-[10px] text-muted-foreground font-mono">
                              {item.matricula} · {item.carrera}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                            {item.currentSemestre}º ({item.currentGrupo})
                          </TableCell>
                          <TableCell className="text-xs font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <ArrowUpRight className="size-3.5" />
                              {item.nextSemestre}º ({item.nextGrupo})
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <p className="text-[11px] text-muted-foreground">
                Nota: Los alumnos que repiten o recursan materias pueden ajustarse de forma
                individual en cualquier momento desde la pestaña <strong>Estudiantes</strong> con el
                botón <strong>Cambiar grupo</strong>.
              </p>
            </div>
          ) : null}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPromotingStudents}
              onClick={() => setShowPromoteDialog(false)}
              className="rounded-xl text-xs font-semibold"
            >
              Cerrar
            </Button>
            <Button
              type="button"
              disabled={
                isPromotingStudents ||
                isLoadingPreview ||
                !promotionPreview ||
                promotionPreview.eligibleItems.length === 0
              }
              onClick={handleConfirmPromoteStudents}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              <CheckCircle2 className="mr-1.5 size-3.5" />
              {isPromotingStudents
                ? "Aplicando avance..."
                : `Confirmar avance (${promotionPreview?.eligibleItems.length ?? 0})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
