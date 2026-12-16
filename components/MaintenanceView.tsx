'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import type {
  DeadlineType,
  ErpSnapshot,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceType,
  ModulePermissions,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import {
  formatCurrency,
  formatDateEs,
  getDeadlineSeverity,
} from '@/lib/format';
import { downloadErpPdfReport } from '@/lib/pdf-reports';
import { CollapsibleSection } from './CollapsibleSection';
import { MultiSelectFilter } from './MultiSelectFilter';
import { PdfExportButton } from './PdfExportButton';
import { MaintenanceStatusText } from './StatusIndicator';

const TASK_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  previsto: 'Previsto',
  en_curso: 'En curso',
  completado: 'Completado',
};

const TASK_TYPE_LABELS: Record<MaintenanceType, string> = {
  preventivo: 'Preventivo',
  correctivo: 'Correctivo',
  averia: 'Avería',
  revision: 'Revisión',
};

const TASK_PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  baja: 'Baja',
  media: 'Media',
  alta: 'Alta',
  critica: 'Crítica',
};

export function MaintenanceView({
  data,
  onRefresh,
  permissions = { read: true, create: true, modify: true },
}: {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  permissions?: ModulePermissions;
}) {
  const [subTab, setSubTab] = useState<'tareas' | 'plazos'>('tareas');
  // Multi-select filters for maintenance tasks
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [taskTypeFilter, setTaskTypeFilter] = useState<string[]>([]);
  const [priorityFilter, setPriorityFilter] = useState<string[]>([]);
  const [taskUnitFilter, setTaskUnitFilter] = useState<string[]>([]);
  const [taskDateFrom, setTaskDateFrom] = useState('');
  const [taskDateTo, setTaskDateTo] = useState('');
  const [taskSearch, setTaskSearch] = useState('');

  // Multi-select filters for compliance deadlines
  const [dlUnitFilter, setDlUnitFilter] = useState<string[]>([]);
  const [dlTypeFilter, setDlTypeFilter] = useState<string[]>([]);
  const [dlSeverityFilter, setDlSeverityFilter] = useState<string[]>([]);
  const [dlSearch, setDlSearch] = useState('');

  const [showTaskModal, setShowTaskModal] = useState(false);
  const [showDeadlineModal, setShowDeadlineModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [taskForm, setTaskForm] = useState({
    unit_id: String(data.fleetUnits[0]?.id ?? ''),
    task_type: 'preventivo' as MaintenanceType,
    title: '',
    description: '',
    status: 'previsto' as MaintenanceStatus,
    priority: 'media' as MaintenancePriority,
    scheduled_date: '2026-12-20',
    odometer_km: '0',
    engine_hours: '0',
    parts_cost_eur: '0',
    labor_cost_eur: '0',
    workshop_provider: 'Taller Propio Cantera',
  });

  const [dlForm, setDlForm] = useState({
    unit_id: String(data.fleetUnits[0]?.id ?? ''),
    deadline_type: 'ITV' as DeadlineType,
    reference_number: '',
    issuer: '',
    due_date: '2027-06-15',
    alert_days_before: '30',
    annual_cost_eur: '120',
    notes: '',
  });

  const unitOptions = useMemo(
    () =>
      data.fleetUnits.map((u) => ({
        value: String(u.id),
        label: `${u.internal_code} · ${u.license_plate}`,
        sublabel: u.brand_model,
      })),
    [data.fleetUnits],
  );

  const deadlineTypeOptions = useMemo(() => {
    const types = Array.from(
      new Set(data.complianceDeadlines.map((d) => d.deadline_type).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, 'es'));
    return types.map((t) => ({ value: t, label: t }));
  }, [data.complianceDeadlines]);

  const filteredTasks = data.maintenanceTasks.filter((t) => {
    if (statusFilter.length > 0 && !statusFilter.includes(t.status)) return false;
    if (taskTypeFilter.length > 0 && !taskTypeFilter.includes(t.task_type)) return false;
    if (priorityFilter.length > 0 && !priorityFilter.includes(t.priority)) return false;
    if (taskUnitFilter.length > 0 && !taskUnitFilter.includes(String(t.unit_id))) return false;
    if (taskDateFrom && t.scheduled_date < taskDateFrom) return false;
    if (taskDateTo && t.scheduled_date > taskDateTo) return false;
    const q = taskSearch.trim().toLowerCase();
    if (q) {
      const unit = data.fleetUnits.find((u) => u.id === t.unit_id);
      const matches =
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.workshop_provider.toLowerCase().includes(q) ||
        (unit?.internal_code.toLowerCase().includes(q) ?? false) ||
        (unit?.license_plate.toLowerCase().includes(q) ?? false) ||
        (unit?.brand_model.toLowerCase().includes(q) ?? false);
      if (!matches) return false;
    }
    return true;
  });

  const sortedDeadlines = [...data.complianceDeadlines]
    .filter((dl) => {
      if (dlUnitFilter.length > 0 && !dlUnitFilter.includes(String(dl.unit_id))) return false;
      if (dlTypeFilter.length > 0 && !dlTypeFilter.includes(dl.deadline_type)) return false;
      if (dlSeverityFilter.length > 0) {
        const sev = getDeadlineSeverity(dl);
        if (!dlSeverityFilter.includes(sev.level)) return false;
      }
      const q = dlSearch.trim().toLowerCase();
      if (q) {
        const unit = data.fleetUnits.find((u) => u.id === dl.unit_id);
        const matches =
          dl.deadline_type.toLowerCase().includes(q) ||
          dl.reference_number.toLowerCase().includes(q) ||
          dl.issuer.toLowerCase().includes(q) ||
          dl.notes.toLowerCase().includes(q) ||
          (unit?.internal_code.toLowerCase().includes(q) ?? false) ||
          (unit?.license_plate.toLowerCase().includes(q) ?? false);
        if (!matches) return false;
      }
      return true;
    })
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  async function handleDownloadTasksPdf() {
    const totalParts = filteredTasks.reduce((a, t) => a + t.parts_cost_eur, 0);
    const totalLabor = filteredTasks.reduce((a, t) => a + t.labor_cost_eur, 0);
    const grandTotal = totalParts + totalLabor;
    const unitLabels = taskUnitFilter
      .map((id) => {
        const u = data.fleetUnits.find((x) => String(x.id) === id);
        return u ? `${u.internal_code} (${u.license_plate})` : id;
      })
      .join(', ');

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Historial y Planificación de Mantenimiento y Averías',
      subtitle: 'Órdenes de trabajo preventivas, reparaciones correctivas y costes de taller',
      fileName: 'informe_mantenimiento_taller',
      orientation: 'landscape',
      filters: [
        {
          label: 'Estados',
          value: statusFilter.map((s) => TASK_STATUS_LABELS[s as MaintenanceStatus] ?? s).join(', '),
        },
        {
          label: 'Tipos',
          value: taskTypeFilter.map((t) => TASK_TYPE_LABELS[t as MaintenanceType] ?? t).join(', '),
        },
        {
          label: 'Prioridades',
          value: priorityFilter
            .map((p) => TASK_PRIORITY_LABELS[p as MaintenancePriority] ?? p)
            .join(', '),
        },
        { label: 'Unidades', value: unitLabels },
        {
          label: 'Fechas',
          value:
            taskDateFrom || taskDateTo
              ? `${taskDateFrom ? formatDateEs(taskDateFrom) : 'Inicio'} a ${taskDateTo ? formatDateEs(taskDateTo) : 'Actualidad'}`
              : '',
        },
        { label: 'Búsqueda', value: taskSearch.trim() },
      ],
      stats: [
        { label: 'Órdenes Listadas', value: String(filteredTasks.length) },
        { label: 'Repuestos', value: formatCurrency(totalParts, 0) },
        { label: 'Mano de Obra', value: formatCurrency(totalLabor, 0) },
        { label: 'Coste Total Taller', value: formatCurrency(grandTotal, 0) },
      ],
      columns: [
        { header: 'Unidad', width: 32 },
        { header: 'Tipo', width: 20 },
        { header: 'Prioridad', width: 18 },
        { header: 'Intervención / Descripción' },
        { header: 'Taller / Proveedor', width: 36 },
        { header: 'F. Prog. / Fin', width: 28 },
        { header: 'Estado', width: 22 },
        { header: 'Coste Total', align: 'right', width: 24 },
      ],
      rows: filteredTasks.map((t) => {
        const u = data.fleetUnits.find((x) => x.id === t.unit_id);
        const total = t.parts_cost_eur + t.labor_cost_eur;
        return [
          u ? `${u.internal_code} · ${u.license_plate}` : `#${t.unit_id}`,
          TASK_TYPE_LABELS[t.task_type],
          TASK_PRIORITY_LABELS[t.priority],
          t.description ? `${t.title} — ${t.description}` : t.title,
          t.workshop_provider,
          t.completed_date
            ? `${formatDateEs(t.scheduled_date)} / ${formatDateEs(t.completed_date)}`
            : formatDateEs(t.scheduled_date),
          TASK_STATUS_LABELS[t.status],
          formatCurrency(total, 0),
        ];
      }),
      totalsRow: [
        `TOTAL (${filteredTasks.length})`,
        '',
        '',
        `Repuestos: ${formatCurrency(totalParts, 0)} · Mano de obra: ${formatCurrency(totalLabor, 0)}`,
        '',
        '',
        '',
        formatCurrency(grandTotal, 0),
      ],
    });
  }

  async function handleDownloadDeadlinesPdf() {
    const totalAnnual = sortedDeadlines.reduce((a, d) => a + d.annual_cost_eur, 0);
    const overdueCount = sortedDeadlines.filter(
      (d) => getDeadlineSeverity(d).level === 'vencido',
    ).length;
    const upcomingCount = sortedDeadlines.filter(
      (d) => getDeadlineSeverity(d).level === 'proximo',
    ).length;
    const unitLabels = dlUnitFilter
      .map((id) => {
        const u = data.fleetUnits.find((x) => String(x.id) === id);
        return u ? `${u.internal_code} (${u.license_plate})` : id;
      })
      .join(', ');
    const sevLabels = dlSeverityFilter
      .map((s) => (s === 'vencido' ? 'Vencido' : s === 'proximo' ? 'Próximo' : 'Vigente'))
      .join(', ');

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Listado de Plazos Legales, ITV, Seguros y Revisiones',
      subtitle: 'Control de vencimientos reglamentarios y costes anuales de la flota',
      fileName: 'informe_plazos_itv_seguros',
      orientation: 'landscape',
      filters: [
        { label: 'Unidades', value: unitLabels },
        { label: 'Tipos de Plazo', value: dlTypeFilter.join(', ') },
        { label: 'Situación', value: sevLabels },
        { label: 'Búsqueda', value: dlSearch.trim() },
      ],
      stats: [
        { label: 'Plazos Listados', value: String(sortedDeadlines.length) },
        { label: 'Vencidos', value: String(overdueCount) },
        { label: 'Próximos', value: String(upcomingCount) },
        { label: 'Coste Anual Total', value: formatCurrency(totalAnnual, 0) },
      ],
      columns: [
        { header: 'Unidad', width: 34 },
        { header: 'Tipo de Plazo', width: 32 },
        { header: 'Referencia / Póliza', width: 34 },
        { header: 'Organismo / Aseguradora' },
        { header: 'Vencimiento', width: 24 },
        { header: 'Situación', width: 30 },
        { header: 'Coste Anual', align: 'right', width: 24 },
      ],
      rows: sortedDeadlines.map((dl) => {
        const u = data.fleetUnits.find((x) => x.id === dl.unit_id);
        const sev = getDeadlineSeverity(dl);
        return [
          u ? `${u.internal_code} · ${u.license_plate}` : `#${dl.unit_id}`,
          dl.deadline_type,
          dl.reference_number,
          dl.notes ? `${dl.issuer} (${dl.notes})` : dl.issuer,
          formatDateEs(dl.due_date),
          sev.label,
          formatCurrency(dl.annual_cost_eur, 0),
        ];
      }),
      totalsRow: [
        `TOTAL (${sortedDeadlines.length})`,
        '',
        '',
        '',
        '',
        '',
        formatCurrency(totalAnnual, 0),
      ],
    });
  }

  async function handleStatusChange(taskId: number, nextStatus: MaintenanceStatus) {
    try {
      const res = await erpFetch('/api/erp/maintenance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: taskId, status: nextStatus }),
      });
      if (res.ok) await onRefresh();
    } catch {
      // silent
    }
  }

  async function handleRenewDeadline(deadlineId: number, currentDueDate: string) {
    const year = Number(currentDueDate.slice(0, 4)) + 1;
    const nextDate = `${year}${currentDueDate.slice(4, 10)}`;
    try {
      const res = await erpFetch('/api/erp/deadlines', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: deadlineId, due_date: nextDate }),
      });
      if (res.ok) await onRefresh();
    } catch {
      // silent
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/maintenance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(taskForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al registrar tarea');
      setShowTaskModal(false);
      setTaskForm({
        unit_id: String(data.fleetUnits[0]?.id ?? ''),
        task_type: 'preventivo',
        title: '',
        description: '',
        status: 'previsto',
        priority: 'media',
        scheduled_date: '2026-12-20',
        odometer_km: '0',
        engine_hours: '0',
        parts_cost_eur: '0',
        labor_cost_eur: '0',
        workshop_provider: 'Taller Propio Cantera',
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateDeadline(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/deadlines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dlForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al guardar vencimiento');
      setShowDeadlineModal(false);
      setDlForm({
        unit_id: String(data.fleetUnits[0]?.id ?? ''),
        deadline_type: 'ITV',
        reference_number: '',
        issuer: '',
        due_date: '2027-06-15',
        alert_days_before: '30',
        annual_cost_eur: '120',
        notes: '',
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('tareas')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'tareas'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Trabajos Previstos y Reparaciones ({data.maintenanceTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('plazos')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'plazos'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ITV, Seguros, Tarjetas y Plazos ({data.complianceDeadlines.length})
          </button>
        </div>

        {permissions.create && (
          <div className="flex items-center gap-2">
            {subTab === 'tareas' ? (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setShowTaskModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nueva Orden / Avería</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setShowDeadlineModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nuevo Plazo / ITV / Seguro</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Section A: Maintenance & Repair History */}
      {subTab === 'tareas' && (
        <CollapsibleSection
          title="Historial y Planificación de Mantenimiento"
          subtitle="Trabajos preventivos previstos, reparaciones y registro de averías por unidad"
          icon={<Wrench className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={`${filteredTasks.length} órdenes`}
          headerActions={
            <PdfExportButton
              onExport={handleDownloadTasksPdf}
              label="Descargar PDF"
              theme="dark"
            />
          }
          defaultOpen={false}
        >

          {/* Multi-Select Filter Bar for Tasks */}
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5">
            <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search
                  className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder="Buscar tarea, matrícula, taller o descripción..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={taskDateFrom}
                  onChange={(e) => setTaskDateFrom(e.target.value)}
                  aria-label="Mantenimiento desde fecha"
                  className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-mono"
                />
                <input
                  type="date"
                  value={taskDateTo}
                  onChange={(e) => setTaskDateTo(e.target.value)}
                  aria-label="Mantenimiento hasta fecha"
                  className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-mono"
                />
                {(statusFilter.length > 0 ||
                  taskTypeFilter.length > 0 ||
                  priorityFilter.length > 0 ||
                  taskUnitFilter.length > 0 ||
                  taskDateFrom ||
                  taskDateTo ||
                  taskSearch.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter([]);
                      setTaskTypeFilter([]);
                      setPriorityFilter([]);
                      setTaskUnitFilter([]);
                      setTaskDateFrom('');
                      setTaskDateTo('');
                      setTaskSearch('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 bg-white rounded-md whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Limpiar</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <MultiSelectFilter
                options={[
                  { value: 'previsto', label: 'Previstos' },
                  { value: 'en_curso', label: 'En curso' },
                  { value: 'completado', label: 'Completados' },
                ]}
                selected={statusFilter}
                onChange={setStatusFilter}
                allLabel="Todos los estados"
                ariaLabel="Filtrar tareas por estado"
              />
              <MultiSelectFilter
                options={[
                  { value: 'preventivo', label: 'Preventivo' },
                  { value: 'correctivo', label: 'Correctivo' },
                  { value: 'averia', label: 'Avería' },
                  { value: 'revision', label: 'Revisión' },
                ]}
                selected={taskTypeFilter}
                onChange={setTaskTypeFilter}
                allLabel="Todos los tipos"
                ariaLabel="Filtrar tareas por tipo"
              />
              <MultiSelectFilter
                options={[
                  { value: 'baja', label: 'Prioridad Baja' },
                  { value: 'media', label: 'Prioridad Media' },
                  { value: 'alta', label: 'Prioridad Alta' },
                  { value: 'critica', label: 'Prioridad Crítica' },
                ]}
                selected={priorityFilter}
                onChange={setPriorityFilter}
                allLabel="Todas las prioridades"
                ariaLabel="Filtrar tareas por prioridad"
              />
              <MultiSelectFilter
                options={unitOptions}
                selected={taskUnitFilter}
                onChange={setTaskUnitFilter}
                allLabel="Todas las unidades"
                ariaLabel="Filtrar tareas por unidad"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Unidad</th>
                  <th className="py-2.5 px-4">Tipo · Tarea</th>
                  <th className="py-2.5 px-4">Taller / Proveedor</th>
                  <th className="py-2.5 px-4">Fechas</th>
                  <th className="py-2.5 px-4 text-right">Coste Total</th>
                  <th className="py-2.5 px-4">Estado</th>
                  <th className="py-2.5 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTasks.map((task) => {
                  const unit = data.fleetUnits.find((u) => u.id === task.unit_id);
                  const totalCost = task.parts_cost_eur + task.labor_cost_eur;
                  return (
                    <tr key={task.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {unit ? `${unit.internal_code} · ${unit.license_plate}` : `#${task.unit_id}`}
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[180px]">
                          {unit?.brand_model}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <Wrench className="h-3 w-3" aria-hidden="true" />
                          <span className="uppercase font-medium text-slate-700">
                            {task.task_type}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Prioridad {task.priority}</span>
                        </div>
                        <div className="font-medium text-slate-900 mt-0.5">{task.title}</div>
                        <div className="text-xs text-slate-500 line-clamp-1">
                          {task.description}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {task.workshop_provider}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                        <div>Prog: {formatDateEs(task.scheduled_date)}</div>
                        {task.completed_date && (
                          <div className="text-emerald-700">
                            Fin: {formatDateEs(task.completed_date)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrency(totalCost, 0)}
                      </td>
                      <td className="py-3 px-4">
                        <MaintenanceStatusText status={task.status} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        {permissions.modify && task.status === 'previsto' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(task.id, 'en_curso')}
                            className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap"
                          >
                            Iniciar
                          </button>
                        )}
                        {permissions.modify && task.status === 'en_curso' && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(task.id, 'completado')}
                            className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800 whitespace-nowrap"
                          >
                            Completar
                          </button>
                        )}
                        {(task.status === 'completado' || !permissions.modify) && (
                          <span className="text-xs text-slate-400">
                            {task.status === 'completado' ? 'Cerrado' : 'Solo lectura'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CollapsibleSection>
      )}

      {/* Section B: ITV, Insurance, Cards & Compliance Deadlines */}
      {subTab === 'plazos' && (
        <CollapsibleSection
          title="Control de ITV, Seguros, Tarjetas y Revisiones Oficiales"
          subtitle="Avisos anticipados configurables antes de cada fecha límite"
          icon={<CalendarClock className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={`${sortedDeadlines.length} plazos`}
          headerActions={
            <PdfExportButton
              onExport={handleDownloadDeadlinesPdf}
              label="Descargar PDF"
              theme="dark"
            />
          }
          defaultOpen={false}
        >

          {/* Multi-Select Filter Bar for Deadlines */}
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={dlSearch}
                onChange={(e) => setDlSearch(e.target.value)}
                placeholder="Buscar matrícula, póliza, organismo..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-[2]">
              <MultiSelectFilter
                options={unitOptions}
                selected={dlUnitFilter}
                onChange={setDlUnitFilter}
                allLabel="Todas las unidades"
                ariaLabel="Filtrar plazos por unidad"
              />
              <MultiSelectFilter
                options={deadlineTypeOptions}
                selected={dlTypeFilter}
                onChange={setDlTypeFilter}
                allLabel="Todos los tipos de plazo"
                ariaLabel="Filtrar plazos por tipo"
              />
              <MultiSelectFilter
                options={[
                  { value: 'vencido', label: 'Vencido' },
                  { value: 'proximo', label: 'Próximo vencimiento' },
                  { value: 'vigente', label: 'Vigente' },
                ]}
                selected={dlSeverityFilter}
                onChange={setDlSeverityFilter}
                allLabel="Todas las situaciones"
                ariaLabel="Filtrar plazos por situación"
              />
            </div>
            {(dlUnitFilter.length > 0 ||
              dlTypeFilter.length > 0 ||
              dlSeverityFilter.length > 0 ||
              dlSearch.trim()) && (
              <button
                type="button"
                onClick={() => {
                  setDlUnitFilter([]);
                  setDlTypeFilter([]);
                  setDlSeverityFilter([]);
                  setDlSearch('');
                }}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 bg-white rounded-md whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpiar</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Unidad</th>
                  <th className="py-2.5 px-4">Plazo · Referencia</th>
                  <th className="py-2.5 px-4">Organismo / Aseguradora</th>
                  <th className="py-2.5 px-4">Vencimiento</th>
                  <th className="py-2.5 px-4">Aviso Previo</th>
                  <th className="py-2.5 px-4 text-right">Coste Anual</th>
                  <th className="py-2.5 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {sortedDeadlines.map((dl) => {
                  const unit = data.fleetUnits.find((u) => u.id === dl.unit_id);
                  const sev = getDeadlineSeverity(dl);
                  return (
                    <tr key={dl.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {unit ? `${unit.internal_code} · ${unit.license_plate}` : `#${dl.unit_id}`}
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[180px]">
                          {unit?.brand_model}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{dl.deadline_type}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {dl.reference_number}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        <div>{dl.issuer}</div>
                        {dl.notes && <div className="text-slate-400">{dl.notes}</div>}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums">
                        <div className="font-medium text-slate-900">
                          {formatDateEs(dl.due_date)}
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold mt-0.5 ${
                            sev.level === 'vencido'
                              ? 'text-red-700'
                              : sev.level === 'proximo'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {sev.level === 'vigente' ? (
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{sev.label}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                        {dl.alert_days_before} días antes
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {formatCurrency(dl.annual_cost_eur, 0)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {permissions.modify ? (
                          <button
                            type="button"
                            onClick={() => handleRenewDeadline(dl.id, dl.due_date)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap"
                            title="Renovar vencimiento +1 año"
                          >
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            <span>Renovar +1 año</span>
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Solo lectura</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CollapsibleSection>
      )}

      {/* Modal: New Maintenance Task */}
      {showTaskModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Registrar Trabajo Previsto o Avería
              </h3>
              <button
                type="button"
                onClick={() => setShowTaskModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Unidad de Flota
                  </label>
                  <select
                    value={taskForm.unit_id}
                    onChange={(e) => setTaskForm({ ...taskForm, unit_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.fleetUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.internal_code} · {u.license_plate} ({u.brand_model})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tipo</label>
                  <select
                    value={taskForm.task_type}
                    onChange={(e) =>
                      setTaskForm({ ...taskForm, task_type: e.target.value as MaintenanceType })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="preventivo">Preventivo</option>
                    <option value="correctivo">Correctivo</option>
                    <option value="averia">Avería</option>
                    <option value="revision">Revisión</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Título de la Intervención
                </label>
                <input
                  required
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                  placeholder="Cambio de filtros y revisión freno retardo"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Descripción Técnica
                </label>
                <textarea
                  rows={2}
                  value={taskForm.description}
                  onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estado</label>
                  <select
                    value={taskForm.status}
                    onChange={(e) =>
                      setTaskForm({ ...taskForm, status: e.target.value as MaintenanceStatus })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="previsto">Previsto</option>
                    <option value="en_curso">En curso</option>
                    <option value="completado">Completado</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prioridad
                  </label>
                  <select
                    value={taskForm.priority}
                    onChange={(e) =>
                      setTaskForm({
                        ...taskForm,
                        priority: e.target.value as MaintenancePriority,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="baja">Baja</option>
                    <option value="media">Media</option>
                    <option value="alta">Alta</option>
                    <option value="critica">Crítica</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha Programada
                  </label>
                  <input
                    required
                    type="date"
                    value={taskForm.scheduled_date}
                    onChange={(e) =>
                      setTaskForm({ ...taskForm, scheduled_date: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Repuestos (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={taskForm.parts_cost_eur}
                    onChange={(e) =>
                      setTaskForm({ ...taskForm, parts_cost_eur: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mano de Obra (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={taskForm.labor_cost_eur}
                    onChange={(e) =>
                      setTaskForm({ ...taskForm, labor_cost_eur: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Taller</label>
                  <input
                    value={taskForm.workshop_provider}
                    onChange={(e) =>
                      setTaskForm({ ...taskForm, workshop_provider: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowTaskModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Guardar Orden'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: New Compliance Deadline */}
      {showDeadlineModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Nuevo Plazo (ITV, Seguro, Tarjeta, Revisión)
              </h3>
              <button
                type="button"
                onClick={() => setShowDeadlineModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDeadline} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unidad</label>
                  <select
                    value={dlForm.unit_id}
                    onChange={(e) => setDlForm({ ...dlForm, unit_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.fleetUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.internal_code} · {u.license_plate}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tipo de Plazo
                  </label>
                  <select
                    value={dlForm.deadline_type}
                    onChange={(e) =>
                      setDlForm({ ...dlForm, deadline_type: e.target.value as DeadlineType })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="ITV">ITV</option>
                    <option value="Seguro">Seguro</option>
                    <option value="Tarjeta Transporte">Tarjeta Transporte</option>
                    <option value="Tacógrafo">Tacógrafo</option>
                    <option value="Revisión Oficial">Revisión Oficial</option>
                    <option value="Certificado CE / Industria">Certificado CE / Industria</option>
                    <option value="Otro">Otro</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nº Póliza / Expediente
                  </label>
                  <input
                    required
                    value={dlForm.reference_number}
                    onChange={(e) => setDlForm({ ...dlForm, reference_number: e.target.value })}
                    placeholder="ITV-47-220194"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Entidad / Aseguradora
                  </label>
                  <input
                    required
                    value={dlForm.issuer}
                    onChange={(e) => setDlForm({ ...dlForm, issuer: e.target.value })}
                    placeholder="ITV Applus"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha Vencimiento
                  </label>
                  <input
                    required
                    type="date"
                    value={dlForm.due_date}
                    onChange={(e) => setDlForm({ ...dlForm, due_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Avisar (días antes)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={dlForm.alert_days_before}
                    onChange={(e) =>
                      setDlForm({ ...dlForm, alert_days_before: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Coste Anual (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={dlForm.annual_cost_eur}
                    onChange={(e) => setDlForm({ ...dlForm, annual_cost_eur: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notas</label>
                <input
                  value={dlForm.notes}
                  onChange={(e) => setDlForm({ ...dlForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowDeadlineModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Guardar Plazo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
