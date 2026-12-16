'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardClock,
  Clock,
  ExternalLink,
  LogIn,
  LogOut,
  Map as MapIcon,
  MapPin,
  Plus,
  RotateCcw,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { WorkCenterMapBoard } from './WorkCenterMapBoard';
import { WorkZonesRowMatrix } from './ZoneStripMatrix';
import type {
  AttendanceLog,
  AttendanceStatus,
  ErpSnapshot,
  FleetUnit,
  ModulePermissions,
  WorkerRole,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { canViewSection } from '@/lib/permissions';
import {
  formatDateEs,
  formatNumber,
  getConfiguredWorkerRoles,
  getWorkerRoleLabel,
} from '@/lib/format';
import { downloadErpPdfReport } from '@/lib/pdf-reports';
import { CollapsibleSection } from './CollapsibleSection';
import { MultiSelectFilter } from './MultiSelectFilter';
import { PdfExportButton } from './PdfExportButton';

const ATTENDANCE_STATUS_TEXT: Record<AttendanceStatus, string> = {
  en_jornada: 'En jornada',
  completado: 'Completado',
  incidencia: 'Incidencia',
  ausencia: 'Ausencia',
};

const ZONE_SUGGESTIONS = [
  'Frente Calizo Nivel 1',
  'Frente Calizo Nivel 2',
  'Planta Trituración Primaria',
  'Planta Clasificación y Cribado',
  'Explanada Acopios y Báscula',
  'Taller Central',
  'Ruta Expedición / Obra',
];

function formatEquipmentDisplay(
  log: AttendanceLog,
  fleetUnits: FleetUnit[],
): string {
  const unitLabels = (log.used_unit_ids || [])
    .map((id) => {
      const u = fleetUnits.find((item) => item.id === id);
      return u ? `${u.internal_code} (${u.license_plate})` : null;
    })
    .filter(Boolean) as string[];

  const parts: string[] = [];
  if (unitLabels.length > 0) {
    parts.push(unitLabels.join(', '));
  }
  if (log.used_equipment && log.used_equipment.trim()) {
    // Avoid duplicating internal codes if already included in used_equipment
    const trimmed = log.used_equipment.trim();
    if (unitLabels.length === 0 || !unitLabels.every((u) => trimmed.includes(u.split(' ')[0]))) {
      parts.push(trimmed);
    }
  }
  return parts.join(' · ') || 'Sin equipo asignado';
}

function AttendanceStatusText({ status }: { status: AttendanceStatus }) {
  if (status === 'en_jornada') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>En jornada</span>
      </span>
    );
  }
  if (status === 'completado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Completado</span>
      </span>
    );
  }
  if (status === 'incidencia') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Incidencia</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Ausencia</span>
    </span>
  );
}

export function AttendanceView({
  data,
  onRefresh,
  permissions = { read: true, create: true, modify: true },
  initialSubTab = 'fichajes',
}: {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  permissions?: ModulePermissions;
  initialSubTab?: 'fichajes' | 'plano';
}) {
  const [activeSubTab, setActiveSubTab] = useState<'fichajes' | 'plano'>(initialSubTab);
  const [selectedMapFocus, setSelectedMapFocus] = useState<{
    zoneId: string;
    workCenter: string;
  } | null>(null);
  const [roleFilter, setRoleFilter] = useState<string[]>([]);
  const [centerFilter, setCenterFilter] = useState<string[]>([]);
  const [zoneFilter, setZoneFilter] = useState<string[]>([]);
  const [workerFilter, setWorkerFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const [showLogModal, setShowLogModal] = useState(false);
  const [clockOutTarget, setClockOutTarget] = useState<{
    id: number;
    workerName: string;
    clockIn: string;
  } | null>(null);
  const [clockOutTime, setClockOutTime] = useState('15:30');
  const [clockOutBreak, setClockOutBreak] = useState('30');
  const [clockOutNotes, setClockOutNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Quick clock-in bar state
  const firstWorker = data.workers[0];
  const [quickWorkerId, setQuickWorkerId] = useState<string>(
    firstWorker ? String(firstWorker.id) : '',
  );
  const [quickRole, setQuickRole] = useState<WorkerRole>(
    firstWorker?.role_type ?? 'maquinista',
  );
  const [quickLabor, setQuickLabor] = useState<string>('Extracción y Arranque en Frente');
  const [quickCenter, setQuickCenter] = useState<string>(
    firstWorker?.work_center ?? 'Cantera Norte · Frente Calizo',
  );
  const [quickZone, setQuickZone] = useState<string>('Frente Calizo Nivel 2');
  const [quickTime, setQuickTime] = useState<string>('07:00');
  const [quickEquipment, setQuickEquipment] = useState<string>('');

  // Full shift log modal state
  const [logForm, setLogForm] = useState({
    worker_id: firstWorker ? String(firstWorker.id) : '',
    work_date: '2026-12-15',
    role_performed: (firstWorker?.role_type ?? 'maquinista') as WorkerRole,
    labor: 'Extracción y Arranque en Frente',
    work_center: firstWorker?.work_center ?? 'Cantera Norte · Frente Calizo',
    work_zone: 'Frente Calizo Nivel 2',
    used_unit_ids: [] as number[],
    used_equipment: '',
    shift_label: 'Mañana (07:00-15:00)',
    clock_in: '07:00',
    clock_out: '15:30',
    break_minutes: '30',
    manual_worked_hours: '',
    status: 'completado' as AttendanceStatus,
    notes: '',
  });

  const configuredRoles = getConfiguredWorkerRoles(
    data.settings?.general?.worker_roles,
  );
  const activeRoles = getConfiguredWorkerRoles(
    data.settings?.general?.worker_roles,
    true,
  );
  const shiftSuggestions = data.settings?.machinery?.default_shifts?.length
    ? data.settings.machinery.default_shifts
    : [
        'Mañana (07:00-15:00)',
        'Tarde (15:00-23:00)',
        'Jornada Partida (08:00-17:00)',
      ];

  const workCenters = Array.from(
    new Set([
      ...(data.settings?.general?.work_centers ?? []),
      ...data.workers.map((w) => w.work_center),
      ...data.attendanceLogs.map((l) => l.work_center),
    ]),
  ).sort((a, b) => a.localeCompare(b, 'es'));

  const workZones = Array.from(
    new Set(data.attendanceLogs.map((l) => l.work_zone).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, 'es'));

  // Group all logs by worker + date to identify same-day multi-segment / multi-role days
  const daySegmentInfo = new Map<
    number,
    { index: number; count: number; uniqueRolesCount: number; dayTotalHours: number }
  >();
  {
    const groups = new Map<string, AttendanceLog[]>();
    for (const log of data.attendanceLogs) {
      const key = `${log.worker_id}|${log.work_date}`;
      const list = groups.get(key) ?? [];
      list.push(log);
      groups.set(key, list);
    }
    for (const list of groups.values()) {
      const ordered = [...list].sort(
        (a, b) => a.clock_in.localeCompare(b.clock_in) || a.id - b.id,
      );
      const uniqueRoles = new Set(
        ordered.map((item) => item.role_performed || 'planta'),
      );
      const dayTotalHours = ordered.reduce((acc, item) => acc + item.worked_hours, 0);
      ordered.forEach((item, idx) => {
        daySegmentInfo.set(item.id, {
          index: idx + 1,
          count: ordered.length,
          uniqueRolesCount: uniqueRoles.size,
          dayTotalHours,
        });
      });
    }
  }

  const roleOptions = useMemo(
    () => configuredRoles.map((r) => ({ value: r.code, label: r.label })),
    [configuredRoles],
  );

  const centerOptions = useMemo(
    () => workCenters.map((c) => ({ value: c, label: c })),
    [workCenters],
  );

  const zoneOptions = useMemo(
    () => workZones.map((z) => ({ value: z, label: z })),
    [workZones],
  );

  const workerOptions = useMemo(
    () =>
      data.workers.map((w) => ({
        value: String(w.id),
        label: `${w.employee_code} · ${w.full_name}`,
        sublabel: w.work_center,
      })),
    [data.workers],
  );

  // Filtered logs (all filters support multi-selection)
  const filteredLogs = data.attendanceLogs.filter((log) => {
    const worker = data.workers.find((w) => w.id === log.worker_id);
    const effectiveRole = log.role_performed || worker?.role_type || '';
    if (roleFilter.length > 0 && !roleFilter.includes(effectiveRole)) return false;
    if (centerFilter.length > 0 && !centerFilter.includes(log.work_center)) return false;
    if (zoneFilter.length > 0 && !zoneFilter.includes(log.work_zone)) return false;
    if (workerFilter.length > 0 && !workerFilter.includes(String(log.worker_id))) return false;
    if (statusFilter.length > 0 && !statusFilter.includes(log.status)) return false;
    if (dateFrom && log.work_date < dateFrom) return false;
    if (dateTo && log.work_date > dateTo) return false;
    return true;
  });

  const hasActiveFilters =
    roleFilter.length > 0 ||
    centerFilter.length > 0 ||
    zoneFilter.length > 0 ||
    workerFilter.length > 0 ||
    statusFilter.length > 0 ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const activeShifts = data.attendanceLogs.filter((l) => l.status === 'en_jornada');
  const totalWorkedHours = filteredLogs.reduce((acc, l) => acc + l.worked_hours, 0);
  const totalOvertimeHours = filteredLogs.reduce((acc, l) => acc + l.overtime_hours, 0);
  const completedCount = filteredLogs.filter((l) => l.status === 'completado').length;

  const workerSummaries = data.workers
    .filter((w) => {
      if (workerFilter.length > 0 && !workerFilter.includes(String(w.id))) return false;
      const hasFilteredLog = filteredLogs.some((l) => l.worker_id === w.id);
      if (roleFilter.length > 0 && !roleFilter.includes(w.role_type) && !hasFilteredLog) {
        return false;
      }
      if (centerFilter.length > 0 && !centerFilter.includes(w.work_center) && !hasFilteredLog) {
        return false;
      }
      if (zoneFilter.length > 0 && !hasFilteredLog) {
        return false;
      }
      if (statusFilter.length > 0 && !hasFilteredLog) {
        return false;
      }
      return true;
    })
    .map((w) => {
      const logs = filteredLogs.filter((l) => l.worker_id === w.id);
      const completedLogs = logs.filter((l) => l.status === 'completado');
      const hours = logs.reduce((acc, l) => acc + l.worked_hours, 0);
      const overtime = logs.reduce((acc, l) => acc + l.overtime_hours, 0);
      const activeLog = logs.find((l) => l.status === 'en_jornada') ?? null;
      const lastZone = logs[0]?.work_zone || '—';
      const extraRoles = Array.from(
        new Set(
          logs
            .map((l) => l.role_performed || w.role_type)
            .filter((r) => r && r !== w.role_type),
        ),
      );
      return {
        worker: w,
        shiftsCount: logs.length,
        completedCount: completedLogs.length,
        hours,
        overtime,
        avgHours: completedLogs.length > 0 ? hours / completedLogs.length : 0,
        activeLog,
        lastZone,
        extraRoles,
      };
    });

  function buildActiveAttendanceFiltersForPdf() {
    const roleLabels = roleFilter
      .map((code) => getWorkerRoleLabel(code, configuredRoles))
      .join(', ');
    const workerLabels = workerFilter
      .map((id) => {
        const w = data.workers.find((x) => String(x.id) === id);
        return w ? `${w.employee_code} (${w.full_name})` : id;
      })
      .join(', ');
    const statusLabels = statusFilter
      .map((s) => ATTENDANCE_STATUS_TEXT[s as AttendanceStatus] ?? s)
      .join(', ');

    return [
      { label: 'Puestos', value: roleLabels },
      { label: 'Centros', value: centerFilter.join(', ') },
      { label: 'Zonas', value: zoneFilter.join(', ') },
      { label: 'Trabajadores', value: workerLabels },
      { label: 'Estados', value: statusLabels },
      {
        label: 'Periodo',
        value:
          dateFrom || dateTo
            ? `${dateFrom ? formatDateEs(dateFrom) : 'Inicio'} a ${dateTo ? formatDateEs(dateTo) : 'Actualidad'}`
            : '',
      },
    ];
  }

  async function handleDownloadHoursSummaryPdf() {
    const sumShifts = workerSummaries.reduce((a, r) => a + r.shiftsCount, 0);
    const sumHours = workerSummaries.reduce((a, r) => a + r.hours, 0);
    const sumOvertime = workerSummaries.reduce((a, r) => a + r.overtime, 0);

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Cómputo de Horas por Trabajador y Centro',
      subtitle: 'Resumen de jornadas registradas, horas trabajadas, horas extra y media diaria',
      fileName: 'informe_computo_horas_trabajadores',
      orientation: 'landscape',
      filters: buildActiveAttendanceFiltersForPdf(),
      stats: [
        { label: 'Trabajadores', value: String(workerSummaries.length) },
        { label: 'Total Fichajes', value: String(sumShifts) },
        { label: 'Horas Trabajadas', value: `${formatNumber(sumHours, 2)} h` },
        { label: 'Horas Extra', value: `+${formatNumber(sumOvertime, 2)} h` },
      ],
      columns: [
        { header: 'Código · Trabajador' },
        { header: 'Puesto Principal', width: 34 },
        { header: 'Centro de Trabajo' },
        { header: 'Última Zona', width: 34 },
        { header: 'Horario Pactado', width: 30 },
        { header: 'Fichajes', align: 'right', width: 18 },
        { header: 'Horas Trab.', align: 'right', width: 24 },
        { header: 'Horas Extra', align: 'right', width: 24 },
        { header: 'Media / Día', align: 'right', width: 22 },
      ],
      rows: workerSummaries.map((row) => [
        `${row.worker.employee_code} · ${row.worker.full_name}`,
        getWorkerRoleLabel(row.worker.role_type, configuredRoles),
        row.worker.work_center,
        row.lastZone,
        row.worker.scheduled_shift,
        String(row.shiftsCount),
        `${formatNumber(row.hours, 2)} h`,
        `+${formatNumber(row.overtime, 2)} h`,
        row.completedCount > 0 ? `${formatNumber(row.avgHours, 2)} h` : '—',
      ]),
      totalsRow: [
        `TOTAL (${workerSummaries.length})`,
        '',
        '',
        '',
        '',
        String(sumShifts),
        `${formatNumber(sumHours, 2)} h`,
        `+${formatNumber(sumOvertime, 2)} h`,
        '',
      ],
    });
  }

  async function handleDownloadAttendanceLogsPdf() {
    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Histórico Detallado de Fichajes, Zonas y Equipos',
      subtitle: 'Registro pormenorizado de jornadas, puestos desempeñados, maquinaria usada y horas',
      fileName: 'informe_historico_fichajes',
      orientation: 'landscape',
      filters: buildActiveAttendanceFiltersForPdf(),
      stats: [
        { label: 'Registros', value: String(filteredLogs.length) },
        { label: 'Jornadas Cerradas', value: String(completedCount) },
        { label: 'Horas Trabajadas', value: `${formatNumber(totalWorkedHours, 2)} h` },
        { label: 'Horas Extra', value: `+${formatNumber(totalOvertimeHours, 2)} h` },
      ],
      columns: [
        { header: 'Fecha', width: 22 },
        { header: 'Trabajador' },
        { header: 'Puesto', width: 30 },
        { header: 'Centro · Zona' },
        { header: 'Maquinaria / Vehículo' },
        { header: 'Horario', align: 'right', width: 26 },
        { header: 'Horas', align: 'right', width: 22 },
        { header: 'Estado', width: 22 },
      ],
      rows: filteredLogs.map((log) => {
        const w = data.workers.find((x) => x.id === log.worker_id);
        const eq = formatEquipmentDisplay(log, data.fleetUnits);
        return [
          formatDateEs(log.work_date),
          w ? `${w.employee_code} · ${w.full_name}` : `#${log.worker_id}`,
          getWorkerRoleLabel(log.role_performed || w?.role_type || 'planta', configuredRoles),
          `${log.work_center}${log.work_zone ? ` · ${log.work_zone}` : ''}`,
          eq,
          `${log.clock_in} - ${log.clock_out || 'Abierto'}`,
          `${formatNumber(log.worked_hours, 2)} h${log.overtime_hours > 0 ? ` (+${formatNumber(log.overtime_hours, 1)})` : ''}`,
          ATTENDANCE_STATUS_TEXT[log.status],
        ];
      }),
      totalsRow: [
        `TOTAL (${filteredLogs.length})`,
        '',
        '',
        '',
        '',
        '',
        `${formatNumber(totalWorkedHours, 2)} h (+${formatNumber(totalOvertimeHours, 2)})`,
        '',
      ],
    });
  }

  async function handleQuickClockIn(e: React.FormEvent) {
    e.preventDefault();
    if (!quickWorkerId) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const w = data.workers.find((x) => x.id === Number(quickWorkerId));
      const res = await erpFetch('/api/erp/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          worker_id: Number(quickWorkerId),
          work_date: '2026-12-15',
          work_center: quickCenter || w?.work_center || 'Cantera Norte',
          role_performed: quickRole,
          labor: quickLabor,
          work_zone: quickZone || quickCenter,
          used_equipment: quickEquipment,
          used_unit_ids: [],
          shift_label: w?.scheduled_shift || 'Mañana',
          clock_in: quickTime,
          clock_out: null,
          break_minutes: 0,
          status: 'en_jornada',
          notes: '',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al fichar entrada');
      setQuickEquipment('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmClockOut(e: React.FormEvent) {
    e.preventDefault();
    if (!clockOutTarget) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/attendance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: clockOutTarget.id,
          clock_out: clockOutTime,
          break_minutes: Number(clockOutBreak),
          notes: clockOutNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al fichar salida');
      setClockOutTarget(null);
      setClockOutNotes('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  function toggleLogUnit(unitId: number) {
    setLogForm((prev) => {
      const exists = prev.used_unit_ids.includes(unitId);
      const nextIds = exists
        ? prev.used_unit_ids.filter((id) => id !== unitId)
        : [...prev.used_unit_ids, unitId];
      return { ...prev, used_unit_ids: nextIds };
    });
  }

  async function handleCreateFullLog(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const unitNames = logForm.used_unit_ids
        .map((id) => {
          const u = data.fleetUnits.find((item) => item.id === id);
          return u ? `${u.internal_code} ${u.brand_model}` : null;
        })
        .filter(Boolean)
        .join(' + ');
      const combinedEquipment = [unitNames, logForm.used_equipment.trim()]
        .filter(Boolean)
        .join(' · ');

      const res = await erpFetch('/api/erp/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          worker_id: Number(logForm.worker_id),
          work_date: logForm.work_date,
          role_performed: logForm.role_performed,
          labor: logForm.labor,
          work_center: logForm.work_center,
          work_zone: logForm.work_zone,
          used_unit_ids: logForm.used_unit_ids,
          used_equipment: combinedEquipment,
          shift_label: logForm.shift_label,
          clock_in: logForm.clock_in,
          clock_out:
            logForm.status === 'en_jornada' || logForm.status === 'ausencia'
              ? null
              : logForm.clock_out,
          break_minutes: Number(logForm.break_minutes),
          manual_worked_hours: logForm.manual_worked_hours || null,
          status: logForm.status,
          notes: logForm.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al guardar jornada');
      setShowLogModal(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  function handleQuickWorkerChange(idStr: string) {
    setQuickWorkerId(idStr);
    const w = data.workers.find((x) => x.id === Number(idStr));
    if (w) {
      setQuickCenter(w.work_center);
      setQuickRole(w.role_type);
    }
  }

  const totalDrawnZones = (data.settings?.general?.work_center_maps ?? []).reduce(
    (sum, m) => sum + (m.zones?.length ?? 0),
    0,
  );

  const showZonesMatrix = canViewSection(permissions, 'zonas_matriz');
  const showPlanoZonas = canViewSection(permissions, 'plano_zonas');
  const showPortalBanner = canViewSection(permissions, 'portal_trabajadores');
  const showKpis = canViewSection(permissions, 'kpis');
  const showTerminal = canViewSection(permissions, 'terminal_fichaje');
  const showHoursSummary = canViewSection(permissions, 'computo_horas');
  const showDetailedLogs = canViewSection(permissions, 'registro_fichajes');

  const hasFichajesTabContent =
    showZonesMatrix ||
    showPortalBanner ||
    showKpis ||
    showTerminal ||
    showHoursSummary ||
    showDetailedLogs;
  const hasAnyVisibleSection = hasFichajesTabContent || showPlanoZonas;

  const effectiveSubTab: 'fichajes' | 'plano' =
    activeSubTab === 'plano' && showPlanoZonas
      ? 'plano'
      : hasFichajesTabContent
        ? 'fichajes'
        : 'plano';

  return (
    <div className="space-y-6">
      {!hasAnyVisibleSection && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          No hay secciones visibles habilitadas para tu perfil en Control de Presencia.
        </div>
      )}

      {/* Primera sección: Matriz de 1 fila con zonas de trabajo en zoom y globos */}
      {effectiveSubTab === 'fichajes' && showZonesMatrix && (
        <WorkZonesRowMatrix
          data={data}
          onOpenZoneMap={
            showPlanoZonas
              ? (zoneId, workCenter) => {
                  setSelectedMapFocus({ zoneId, workCenter });
                  setActiveSubTab('plano');
                }
              : undefined
          }
        />
      )}

      {/* Sub-tab Switcher: Fichajes vs Plano de Zonas y Globos */}
      {hasAnyVisibleSection && (
      <div className="bg-slate-900 border-l-4 border-amber-500 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Control de Presencia y Ubicación en Centro de Trabajo
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Alterne entre el registro de fichajes y el plano fotográfico con perímetros de zonas y globos de personal
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 bg-slate-800 p-1 rounded-md border border-slate-700 self-start sm:self-auto">
          {hasFichajesTabContent && (
            <button
              type="button"
              onClick={() => setActiveSubTab('fichajes')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                effectiveSubTab === 'fichajes'
                  ? 'bg-amber-400 text-slate-950 font-bold shadow-xs'
                  : 'text-slate-200 hover:bg-slate-700'
              }`}
            >
              <ClipboardClock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fichajes y Jornadas</span>
            </button>
          )}
          {showPlanoZonas && (
            <button
              type="button"
              onClick={() => setActiveSubTab('plano')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                effectiveSubTab === 'plano'
                  ? 'bg-amber-400 text-slate-950 font-bold shadow-xs'
                  : 'text-slate-200 hover:bg-slate-700'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Plano de Zonas y Globos</span>
              {totalDrawnZones > 0 && (
                <span
                  className={`ml-0.5 px-1.5 py-0 rounded font-mono text-[10px] ${
                    effectiveSubTab === 'plano'
                      ? 'bg-slate-950/15 text-slate-950'
                      : 'bg-slate-700 text-amber-300'
                  }`}
                >
                  {totalDrawnZones}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
      )}

      {!hasAnyVisibleSection ? null : effectiveSubTab === 'plano' ? (
        <WorkCenterMapBoard
          data={data}
          onRefresh={onRefresh}
          canEditZones={false}
          canEditPins={permissions.modify || permissions.create}
          initialFocusZone={selectedMapFocus}
        />
      ) : (
        <>
          {/* Worker Portal Callout Banner */}
          {showPortalBanner && (
          <section className="bg-slate-900 text-white rounded-lg p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 bg-amber-600 rounded-md shrink-0">
            <ClipboardClock className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              Página Dedicada de Fichaje para Trabajadores
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Los maquinistas, conductores y operarios de planta disponen de una pantalla directa para apuntar sus horas, puesto, zona trabajada y maquinaria o vehículos utilizados.
            </p>
          </div>
        </div>
        <Link
          href="/fichaje"
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0"
        >
          <span>Abrir Portal de Trabajadores</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </section>
      )}

      {/* KPI Strip — 4 columns */}
      {showKpis && (
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Personal en Jornada Ahora</span>
            <UserCheck className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {activeShifts.length} activos
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Plantilla total: {data.workers.length} trabajadores
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Horas Trabajadas (Filtro)</span>
            <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatNumber(totalWorkedHours, 2)} h
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {completedCount} jornadas cerradas
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Horas Extra Computadas</span>
            <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            +{formatNumber(totalOvertimeHours, 2)} h
          </p>
          <p className="mt-1 text-xs text-slate-500">Sobre jornada diaria pactada</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Zonas y Centros Activos</span>
            <MapPin className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {workZones.length} zonas
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {workCenters.length} centros · {filteredLogs.length} registros
          </p>
        </div>
      </section>
      )}

      {/* Quick Clock-In & Active Shifts Panel */}
      {showTerminal && (
        <CollapsibleSection
          title="Terminal de Fichaje en Supervisión"
          subtitle="Registre entradas rápidas con puesto, zona y maquinaria o vehículos asignados"
          icon={<Clock className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={`${activeShifts.length} en jornada`}
          headerActions={
            permissions.create ? (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setShowLogModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Registrar Jornada</span>
              </button>
            ) : undefined
          }
          defaultOpen={false}
          contentClassName="px-5 py-5 space-y-5"
        >

        {/* Clock-in form */}
        {permissions.create && (
        <form
          onSubmit={handleQuickClockIn}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-3 border-t border-slate-100"
        >
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Trabajador
            </label>
            <select
              value={quickWorkerId}
              onChange={(e) => handleQuickWorkerChange(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
            >
              {data.workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.employee_code} · {w.full_name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Puesto Realizado
            </label>
            <select
              value={quickRole}
              onChange={(e) => setQuickRole(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
            >
              {activeRoles.map((role) => (
                <option key={role.code} value={role.code}>
                  {role.label}
                </option>
              ))}
              {!activeRoles.some((r) => r.code === quickRole) && quickRole && (
                <option value={quickRole}>
                  {getWorkerRoleLabel(quickRole, configuredRoles)}
                </option>
              )}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Zona Trabajada
            </label>
            <input
              required
              value={quickZone}
              onChange={(e) => setQuickZone(e.target.value)}
              list="erp-zone-suggestions"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Equipo / Vehículo
            </label>
            <input
              value={quickEquipment}
              onChange={(e) => setQuickEquipment(e.target.value)}
              placeholder="Ej: MAQ-01 CAT 336"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </div>
          <div className="md:col-span-1">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Entrada
            </label>
            <input
              required
              type="time"
              value={quickTime}
              onChange={(e) => setQuickTime(e.target.value)}
              className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md font-mono"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 transition-colors whitespace-nowrap disabled:opacity-60 shadow-xs"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fichar Entrada</span>
            </button>
          </div>
          <datalist id="erp-zone-suggestions">
            {(data.settings?.general?.work_zones?.length
              ? data.settings.general.work_zones
              : ZONE_SUGGESTIONS
            ).map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
          <datalist id="erp-shift-suggestions">
            {shiftSuggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </form>
        )}

        {/* Currently clocked-in personnel */}
        {activeShifts.length > 0 && (
          <div className="pt-4 border-t border-slate-100">
            <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
              Trabajadores Actualmente en Jornada ({activeShifts.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeShifts.map((shift) => {
                const w = data.workers.find((x) => x.id === shift.worker_id);
                const eqDisplay = formatEquipmentDisplay(shift, data.fleetUnits);
                return (
                  <div
                    key={shift.id}
                    className="flex items-center justify-between gap-3 p-3 border border-slate-200 rounded-md bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {w?.full_name ?? `Trabajador #${shift.worker_id}`}
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          ·{' '}
                          {getWorkerRoleLabel(
                            shift.role_performed || w?.role_type || 'planta',
                            configuredRoles,
                          )}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5 truncate">
                        Zona: {shift.work_zone || shift.work_center} · {eqDisplay}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        Entrada {shift.clock_in} · {shift.work_center}
                      </div>
                    </div>
                    {permissions.modify && (
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg('');
                          setClockOutTime('15:30');
                          setClockOutBreak('30');
                          setClockOutNotes(shift.notes);
                          setClockOutTarget({
                            id: shift.id,
                            workerName: w?.full_name ?? `#${shift.worker_id}`,
                            clockIn: shift.clock_in,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-md hover:bg-red-700 whitespace-nowrap shrink-0 shadow-xs"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Fichar Salida</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </CollapsibleSection>
      )}

      {/* Multi-Select Filters Bar for Worker, Role, Center, Zone & Status */}
      {(showHoursSummary || showDetailedLogs) && (
        <CollapsibleSection
          title="Filtros Múltiples de Consulta e Informes PDF"
          subtitle="Filtre simultáneamente por puestos, centros, zonas, trabajadores, estados y rango de fechas"
          icon={<MapPin className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={hasActiveFilters ? 'Filtros activos' : 'Sin filtros'}
          headerActions={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setRoleFilter([]);
                  setCenterFilter([]);
                  setZoneFilter([]);
                  setWorkerFilter([]);
                  setStatusFilter([]);
                  setDateFrom('');
                  setDateTo('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-md whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            ) : undefined
          }
          defaultOpen={false}
          contentClassName="p-4"
        >

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
          <MultiSelectFilter
            options={roleOptions}
            selected={roleFilter}
            onChange={setRoleFilter}
            allLabel="Todos los puestos"
            ariaLabel="Filtrar por puestos"
          />

          <MultiSelectFilter
            options={centerOptions}
            selected={centerFilter}
            onChange={setCenterFilter}
            allLabel="Todos los centros"
            ariaLabel="Filtrar por centros"
          />

          <MultiSelectFilter
            options={zoneOptions}
            selected={zoneFilter}
            onChange={setZoneFilter}
            allLabel="Todas las zonas"
            ariaLabel="Filtrar por zonas trabajadas"
          />

          <MultiSelectFilter
            options={workerOptions}
            selected={workerFilter}
            onChange={setWorkerFilter}
            allLabel="Todos los trabajadores"
            ariaLabel="Filtrar por trabajadores"
          />

          <MultiSelectFilter
            options={[
              { value: 'en_jornada', label: 'En jornada' },
              { value: 'completado', label: 'Completado' },
              { value: 'incidencia', label: 'Incidencia' },
              { value: 'ausencia', label: 'Ausencia' },
            ]}
            selected={statusFilter}
            onChange={setStatusFilter}
            allLabel="Todos los estados"
            ariaLabel="Filtrar por estado de jornada"
          />

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="Desde fecha"
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-md font-mono"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="Hasta fecha"
            className="px-2.5 py-2 text-xs border border-slate-200 rounded-md font-mono"
          />
        </div>
        </CollapsibleSection>
      )}

      {/* Aggregated Hours Summary by Worker & Center */}
      {showHoursSummary && (
        <CollapsibleSection
          title="Cómputo de Horas por Trabajador y Centro"
          subtitle="Resumen de jornadas, zonas asignadas, horas trabajadas y horas extra"
          icon={<UserCheck className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={`${workerSummaries.length} trabajadores`}
          headerActions={
            <PdfExportButton
              onExport={handleDownloadHoursSummaryPdf}
              label="Descargar PDF"
              theme="dark"
            />
          }
          defaultOpen={false}
        >

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Código · Trabajador</th>
                <th className="py-2.5 px-4">Puesto</th>
                <th className="py-2.5 px-4">Centro · Última Zona</th>
                <th className="py-2.5 px-4">Horario Pactado</th>
                <th className="py-2.5 px-4 text-right">Fichajes</th>
                <th className="py-2.5 px-4 text-right">Horas Trabajadas</th>
                <th className="py-2.5 px-4 text-right">Horas Extra</th>
                <th className="py-2.5 px-4 text-right">Media / Día</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {workerSummaries.map((row) => (
                <tr key={row.worker.id} className="odd:bg-white even:bg-amber-50/60 hover:bg-amber-100/40 transition-colors">
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => {
                        const idStr = String(row.worker.id);
                        setWorkerFilter((prev) =>
                          prev.includes(idStr)
                            ? prev.filter((x) => x !== idStr)
                            : [...prev, idStr],
                        );
                      }}
                      className="text-left hover:text-amber-700"
                    >
                      <span className="font-mono text-xs font-semibold text-slate-700">
                        {row.worker.employee_code}
                      </span>
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-medium text-slate-900">
                        {row.worker.full_name}
                      </span>
                    </button>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-700">
                    <div>{getWorkerRoleLabel(row.worker.role_type, configuredRoles)}</div>
                    {row.extraRoles.length > 0 && (
                      <div className="text-[11px] text-amber-700 mt-0.5">
                        También:{' '}
                        {row.extraRoles
                          .map((r) => getWorkerRoleLabel(r, configuredRoles))
                          .join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">
                    <div>{row.worker.work_center}</div>
                    <div className="text-slate-400">Zona: {row.lastZone}</div>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                    {row.worker.scheduled_shift}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                    {row.shiftsCount}
                    {row.activeLog ? ' (1 abierta)' : ''}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatNumber(row.hours, 2)} h
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                    +{formatNumber(row.overtime, 2)} h
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                    {row.completedCount > 0
                      ? `${formatNumber(row.avgHours, 2)} h`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>
      )}

      {/* Detailed Attendance Logs Table */}
      {showDetailedLogs && (
        <CollapsibleSection
          title="Registro Detallado de Fichajes, Zonas y Equipos Utilizados"
          subtitle="Puesto desempeñado, zona de trabajo, maquinaria o vehículos usados y horas computadas"
          icon={<ClipboardClock className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={`${filteredLogs.length} registros`}
          headerActions={
            <PdfExportButton
              onExport={handleDownloadAttendanceLogsPdf}
              label="Descargar PDF"
              theme="dark"
            />
          }
          defaultOpen={false}
        >

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Fecha</th>
                <th className="py-2.5 px-4">Trabajador · Puesto</th>
                <th className="py-2.5 px-4">Zona y Centro</th>
                <th className="py-2.5 px-4">Maquinaria / Vehículo Usado</th>
                <th className="py-2.5 px-4 text-right">Horario</th>
                <th className="py-2.5 px-4 text-right">Horas</th>
                <th className="py-2.5 px-4">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-500">
                    No existen registros de fichaje para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const worker = data.workers.find((w) => w.id === log.worker_id);
                  const equipmentLabel = formatEquipmentDisplay(log, data.fleetUnits);
                  const segInfo = daySegmentInfo.get(log.id);
                  return (
                    <tr key={log.id} className="odd:bg-white even:bg-amber-50/60 hover:bg-amber-100/40 transition-colors">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <div>{formatDateEs(log.work_date)}</div>
                        {segInfo && segInfo.count > 1 && (
                          <div className="font-sans text-[11px] text-amber-700 mt-0.5">
                            Tramo {segInfo.index}/{segInfo.count}
                            {segInfo.uniqueRolesCount > 1
                              ? ` · ${segInfo.uniqueRolesCount} puestos`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">
                          {worker?.full_name ?? `Trabajador #${log.worker_id}`}
                        </div>
                        <div className="text-xs text-slate-500">
                          {worker?.employee_code ?? ''} ·{' '}
                          <span className="font-medium text-slate-700">
                            {getWorkerRoleLabel(
                              log.role_performed || worker?.role_type || 'planta',
                              configuredRoles,
                            )}
                          </span>
                          {worker &&
                            log.role_performed &&
                            log.role_performed !== worker.role_type && (
                              <span className="text-amber-700"> (cambio de puesto)</span>
                            )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">
                        <div className="font-medium text-slate-900">
                          {log.work_zone || log.work_center}
                        </div>
                        <div className="text-slate-500">
                          {log.work_center} · {log.shift_label}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 max-w-xs">
                        <div className="flex items-start gap-1.5">
                          <Truck className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{equipmentLabel}</span>
                        </div>
                        {log.notes && (
                          <div className="text-slate-400 mt-0.5 truncate">{log.notes}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                        <div>
                          {log.clock_in} – {log.clock_out ?? '...'}
                        </div>
                        <div className="text-slate-400">{log.break_minutes} min pausa</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {log.status === 'en_jornada'
                          ? 'En curso'
                          : `${formatNumber(log.worked_hours, 2)} h`}
                        {log.overtime_hours > 0 && (
                          <span className="block text-amber-700 font-normal">
                            +{formatNumber(log.overtime_hours, 2)} h extra
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <AttendanceStatusText status={log.status} />
                          {permissions.modify && log.status === 'en_jornada' && (
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg('');
                                setClockOutTime('15:30');
                                setClockOutBreak('30');
                                setClockOutNotes(log.notes);
                                setClockOutTarget({
                                  id: log.id,
                                  workerName: worker?.full_name ?? `#${log.worker_id}`,
                                  clockIn: log.clock_in,
                                });
                              }}
                              className="px-2 py-1 text-xs font-medium border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap"
                            >
                              Cerrar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>
      )}

      {/* Modal: Clock-Out Shift */}
      {clockOutTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Fichar Salida — {clockOutTarget.workerName}
              </h3>
              <button
                type="button"
                onClick={() => setClockOutTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmClockOut} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}
              <p className="text-xs text-slate-600 font-mono">
                Hora de entrada registrada: {clockOutTarget.clockIn}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hora Salida
                  </label>
                  <input
                    required
                    type="time"
                    value={clockOutTime}
                    onChange={(e) => setClockOutTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pausa / Descanso (min)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="240"
                    value={clockOutBreak}
                    onChange={(e) => setClockOutBreak(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observaciones de cierre
                </label>
                <input
                  value={clockOutNotes}
                  onChange={(e) => setClockOutNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setClockOutTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting ? 'Cerrando...' : 'Confirmar Salida'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Log Complete Shift */}
      {showLogModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Registrar Jornada / Parte Completo
              </h3>
              <button
                type="button"
                onClick={() => setShowLogModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateFullLog} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Trabajador
                  </label>
                  <select
                    value={logForm.worker_id}
                    onChange={(e) => {
                      const w = data.workers.find((x) => x.id === Number(e.target.value));
                      setLogForm({
                        ...logForm,
                        worker_id: e.target.value,
                        work_center: w?.work_center ?? logForm.work_center,
                        role_performed: w?.role_type ?? logForm.role_performed,
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.workers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.employee_code} · {w.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Puesto Desempeñado
                  </label>
                  <select
                    value={logForm.role_performed}
                    onChange={(e) =>
                      setLogForm({
                        ...logForm,
                        role_performed: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {activeRoles.map((role) => (
                      <option key={role.code} value={role.code}>
                        {role.label}
                      </option>
                    ))}
                    {!activeRoles.some((r) => r.code === logForm.role_performed) &&
                      logForm.role_performed && (
                        <option value={logForm.role_performed}>
                          {getWorkerRoleLabel(logForm.role_performed, configuredRoles)}
                        </option>
                      )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
                  <input
                    required
                    type="date"
                    value={logForm.work_date}
                    onChange={(e) => setLogForm({ ...logForm, work_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Centro de Trabajo
                  </label>
                  <input
                    required
                    value={logForm.work_center}
                    onChange={(e) => setLogForm({ ...logForm, work_center: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Zona Trabajada
                  </label>
                  <input
                    required
                    value={logForm.work_zone}
                    onChange={(e) => setLogForm({ ...logForm, work_zone: e.target.value })}
                    list="erp-zone-suggestions"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Turno / Horario
                  </label>
                  <input
                    required
                    value={logForm.shift_label}
                    onChange={(e) => setLogForm({ ...logForm, shift_label: e.target.value })}
                    list="erp-shift-suggestions"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Maquinaria o Vehículos de Flota Utilizados
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-2 border border-slate-200 rounded-md bg-slate-50">
                  {data.fleetUnits.map((unit) => {
                    const checked = logForm.used_unit_ids.includes(unit.id);
                    return (
                      <label
                        key={unit.id}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded text-xs cursor-pointer border ${
                          checked
                            ? 'bg-amber-50 border-amber-300 text-slate-900 font-medium'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLogUnit(unit.id)}
                          className="accent-amber-600"
                        />
                        <span className="truncate">
                          <span className="font-mono font-semibold">{unit.internal_code}</span> ·{' '}
                          {unit.brand_model} ({unit.license_plate})
                        </span>
                      </label>
                    );
                  })}
                </div>
                <input
                  value={logForm.used_equipment}
                  onChange={(e) =>
                    setLogForm({ ...logForm, used_equipment: e.target.value })
                  }
                  placeholder="Equipo adicional o planta fija (ej: Machacadora Primaria Metso C120)"
                  className="mt-2 w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Entrada</label>
                  <input
                    required
                    type="time"
                    value={logForm.clock_in}
                    onChange={(e) => setLogForm({ ...logForm, clock_in: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Salida</label>
                  <input
                    type="time"
                    value={logForm.clock_out}
                    onChange={(e) => setLogForm({ ...logForm, clock_out: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pausa (min)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="240"
                    value={logForm.break_minutes}
                    onChange={(e) =>
                      setLogForm({ ...logForm, break_minutes: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas (opcional)
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    max="24"
                    placeholder="Auto"
                    value={logForm.manual_worked_hours}
                    onChange={(e) =>
                      setLogForm({ ...logForm, manual_worked_hours: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estado</label>
                  <select
                    value={logForm.status}
                    onChange={(e) =>
                      setLogForm({ ...logForm, status: e.target.value as AttendanceStatus })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="completado">Completado</option>
                    <option value="en_jornada">En jornada</option>
                    <option value="incidencia">Incidencia</option>
                    <option value="ausencia">Ausencia</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notas</label>
                <input
                  value={logForm.notes}
                  onChange={(e) => setLogForm({ ...logForm, notes: e.target.value })}
                  placeholder="Operación realizada o incidencia"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowLogModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Guardar Registro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
