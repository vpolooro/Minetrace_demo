'use client';

import { useMemo, useState } from 'react';
import { BarChart3, Factory, Plus, RotateCcw, Search, X } from 'lucide-react';
import type { ErpSnapshot, ModulePermissions, ShiftType } from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import {
  calcProductionTotalCost,
  formatCurrency,
  formatDateEs,
  formatNumber,
} from '@/lib/format';
import { canViewSection } from '@/lib/permissions';
import { downloadErpPdfReport } from '@/lib/pdf-reports';
import { CollapsibleSection } from './CollapsibleSection';
import { MultiSelectFilter } from './MultiSelectFilter';
import { PdfExportButton } from './PdfExportButton';
import { WorkZonesRowMatrix } from './ZoneStripMatrix';
import type { NavTab } from './OverviewView';

export function ProductionView({
  data,
  onRefresh,
  permissions = { read: true, create: true, modify: true },
  onNavigate,
}: {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  permissions?: ModulePermissions;
  onNavigate?: (tab: NavTab, subTab?: string) => void;
}) {
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [form, setForm] = useState({
    batch_code: 'LOTE-2612-05',
    production_date: '2026-12-15',
    shift: 'Mañana' as ShiftType,
    stockpile_id: String(data.stockpiles[0]?.id ?? ''),
    primary_machine: 'Machacadora Primaria Metso C120 + Criba S3',
    tons_produced: '',
    operating_hours: '8',
    energy_cost_eur: '',
    blasting_cost_eur: '',
    wear_parts_cost_eur: '',
    labor_cost_eur: '',
    maintenance_alloc_eur: '',
    notes: '',
  });

  // Multi-select filter state
  const [shiftFilter, setShiftFilter] = useState<string[]>([]);
  const [stockpileFilter, setStockpileFilter] = useState<string[]>([]);
  const [machineFilter, setMachineFilter] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');

  const machineOptions = useMemo(() => {
    const unique = Array.from(
      new Set(data.productionLogs.map((p) => p.primary_machine).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, 'es'));
    return unique.map((m) => ({ value: m, label: m }));
  }, [data.productionLogs]);

  const stockpileOptions = useMemo(
    () =>
      data.stockpiles.map((s) => ({
        value: String(s.id),
        label: `${s.code} · ${s.material_name}`,
        sublabel: s.zone_location,
      })),
    [data.stockpiles],
  );

  const filteredProductionLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.productionLogs.filter((log) => {
      if (shiftFilter.length > 0 && !shiftFilter.includes(log.shift)) return false;
      if (stockpileFilter.length > 0 && !stockpileFilter.includes(String(log.stockpile_id))) {
        return false;
      }
      if (machineFilter.length > 0 && !machineFilter.includes(log.primary_machine)) {
        return false;
      }
      if (dateFrom && log.production_date < dateFrom) return false;
      if (dateTo && log.production_date > dateTo) return false;
      if (q) {
        const sp = data.stockpiles.find((s) => s.id === log.stockpile_id);
        const matches =
          log.batch_code.toLowerCase().includes(q) ||
          log.primary_machine.toLowerCase().includes(q) ||
          log.notes.toLowerCase().includes(q) ||
          (sp?.code.toLowerCase().includes(q) ?? false) ||
          (sp?.material_name.toLowerCase().includes(q) ?? false);
        if (!matches) return false;
      }
      return true;
    });
  }, [
    data.productionLogs,
    data.stockpiles,
    shiftFilter,
    stockpileFilter,
    machineFilter,
    dateFrom,
    dateTo,
    search,
  ]);

  const hasActiveFilters =
    shiftFilter.length > 0 ||
    stockpileFilter.length > 0 ||
    machineFilter.length > 0 ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(search.trim());

  const totals = filteredProductionLogs.reduce(
    (acc, p) => {
      acc.tons += p.tons_produced;
      acc.hours += p.operating_hours;
      acc.energy += p.energy_cost_eur;
      acc.blasting += p.blasting_cost_eur;
      acc.wear += p.wear_parts_cost_eur;
      acc.labor += p.labor_cost_eur;
      acc.maint += p.maintenance_alloc_eur;
      return acc;
    },
    { tons: 0, hours: 0, energy: 0, blasting: 0, wear: 0, labor: 0, maint: 0 },
  );

  const grandCost =
    totals.energy + totals.blasting + totals.wear + totals.labor + totals.maint;
  const avgCostPerTon = totals.tons > 0 ? grandCost / totals.tons : 0;
  const avgProductivity = totals.hours > 0 ? totals.tons / totals.hours : 0;

  const costBreakdown = [
    { label: 'Voladura / Explosivos', value: totals.blasting, color: 'bg-slate-900' },
    { label: 'Energía / Gasóleo Planta', value: totals.energy, color: 'bg-amber-600' },
    { label: 'Mano de Obra Operación', value: totals.labor, color: 'bg-slate-600' },
    { label: 'Desgaste Mandíbulas / Mallas', value: totals.wear, color: 'bg-amber-400' },
    { label: 'Imputación Mantenimiento', value: totals.maint, color: 'bg-slate-400' },
  ];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al guardar parte de producción');
      setShowModal(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  const [sortField, setSortField] = useState<'production_date' | 'batch_code' | 'shift' | 'tons_produced' | 'operating_hours'>('production_date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  function handleSort(field: typeof sortField) {
    if (sortField === field) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  }

  const sortedProductionLogs = [...filteredProductionLogs].sort((a, b) => {
    let valA: string | number = a[sortField];
    let valB: string | number = b[sortField];
    if (typeof valA === 'string') {
      valA = valA.toLowerCase();
      valB = (valB as string).toLowerCase();
    }
    if (valA < valB) return sortDir === 'asc' ? -1 : 1;
    if (valA > valB) return sortDir === 'asc' ? 1 : -1;
    return 0;
  });

  async function handleDownloadProductionPdf() {
    const selectedSpLabels = stockpileFilter
      .map((id) => {
        const sp = data.stockpiles.find((s) => String(s.id) === id);
        return sp ? `${sp.code} (${sp.material_name})` : id;
      })
      .join(', ');

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Histórico de Partes Diarios de Producción y Maquinaria',
      subtitle: 'Control de lotes producidos, horas de machaqueo, rendimiento y costes imputados',
      fileName: 'informe_produccion_lotes',
      orientation: 'landscape',
      filters: [
        { label: 'Turnos', value: shiftFilter.join(', ') },
        { label: 'Acopios', value: selectedSpLabels },
        { label: 'Equipos / Líneas', value: machineFilter.join(', ') },
        {
          label: 'Periodo',
          value:
            dateFrom || dateTo
              ? `${dateFrom ? formatDateEs(dateFrom) : 'Inicio'} a ${dateTo ? formatDateEs(dateTo) : 'Actualidad'}`
              : '',
        },
        { label: 'Búsqueda', value: search.trim() },
      ],
      stats: [
        { label: 'Partes Listados', value: String(sortedProductionLogs.length) },
        { label: 'Producción Total', value: `${formatNumber(totals.tons, 0)} t` },
        { label: 'Horas Operación', value: `${formatNumber(totals.hours, 1)} h (${formatNumber(avgProductivity, 1)} t/h)` },
        { label: 'Coste Total Imputado', value: formatCurrency(grandCost, 0) },
        { label: 'Coste Medio', value: `${formatCurrency(avgCostPerTon, 2)} / t` },
      ],
      columns: [
        { header: 'Lote', width: 28 },
        { header: 'Fecha', width: 22 },
        { header: 'Turno', width: 18 },
        { header: 'Equipo / Línea' },
        { header: 'Acopio Destino' },
        { header: 'Toneladas', align: 'right', width: 24 },
        { header: 'Horas', align: 'right', width: 18 },
        { header: 'Rend. (t/h)', align: 'right', width: 22 },
        { header: 'Coste Total', align: 'right', width: 26 },
        { header: 'Coste / t', align: 'right', width: 22 },
      ],
      rows: sortedProductionLogs.map((log) => {
        const sp = data.stockpiles.find((s) => s.id === log.stockpile_id);
        const total = calcProductionTotalCost(log);
        const unitCost = log.tons_produced > 0 ? total / log.tons_produced : 0;
        const tph = log.operating_hours > 0 ? log.tons_produced / log.operating_hours : 0;
        return [
          log.batch_code,
          formatDateEs(log.production_date),
          log.shift,
          log.primary_machine,
          sp ? `${sp.code} · ${sp.material_name}` : `#${log.stockpile_id}`,
          `${formatNumber(log.tons_produced, 0)} t`,
          `${formatNumber(log.operating_hours, 1)} h`,
          `${formatNumber(tph, 1)} t/h`,
          formatCurrency(total, 0),
          formatCurrency(unitCost, 2),
        ];
      }),
      totalsRow: [
        `TOTAL (${sortedProductionLogs.length})`,
        '',
        '',
        '',
        '',
        `${formatNumber(totals.tons, 0)} t`,
        `${formatNumber(totals.hours, 1)} h`,
        `${formatNumber(avgProductivity, 1)} t/h`,
        formatCurrency(grandCost, 0),
        formatCurrency(avgCostPerTon, 2),
      ],
    });
  }

  const showZonesMatrix = canViewSection(permissions, 'zonas_matriz');
  const showKpis = canViewSection(permissions, 'kpis');
  const showCostStructure = canViewSection(permissions, 'estructura_costes');
  const showProductionLogs = canViewSection(permissions, 'partes_produccion');
  const hasAnyVisibleSection =
    showZonesMatrix || showKpis || showCostStructure || showProductionLogs;

  return (
    <div className="space-y-6">
      {!hasAnyVisibleSection && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          No hay secciones visibles habilitadas para tu perfil en Maquinaria y Producción.
        </div>
      )}

      {/* Primera sección: Matriz de 1 fila con zonas de trabajo en zoom y globos */}
      {showZonesMatrix && (
        <WorkZonesRowMatrix
          data={data}
          onOpenZoneMap={onNavigate ? () => onNavigate('presencia', 'plano') : undefined}
        />
      )}

      {/* Top KPI Row */}
      {showKpis && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <span className="text-xs font-medium text-slate-500">Producción Acumulada</span>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatNumber(totals.tons, 0)} t
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {formatNumber(totals.hours, 1)} h de machaqueo
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <span className="text-xs font-medium text-slate-500">Rendimiento Medio Planta</span>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatNumber(avgProductivity, 1)} t/h
          </p>
          <p className="mt-1 text-xs text-slate-500">Productividad efectiva por turno</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <span className="text-xs font-medium text-slate-500">Coste Total Imputado</span>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrency(grandCost, 0)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Todos los centros de coste</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <span className="text-xs font-medium text-slate-500">Coste Unitario Medio</span>
          <p className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {formatCurrency(avgCostPerTon, 2)} / t
          </p>
          <p className="mt-1 text-xs text-slate-500">Actualiza coste medio en acopio</p>
        </div>
      </div>
      )}

      {/* Cost Structure Bar + Action */}
      {showCostStructure && (
        <CollapsibleSection
          title="Estructura de Costes de Producción"
          subtitle="Distribución por partida entre voladura, energía, desgaste, personal y mantenimiento"
          icon={<BarChart3 className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={formatCurrency(grandCost, 0)}
          headerActions={
            permissions.create ? (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setShowModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-md transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nuevo Parte de Producción</span>
              </button>
            ) : undefined
          }
          defaultOpen={false}
          contentClassName="p-5"
        >
          {/* Stacked proportional bar */}
          <div className="h-3.5 w-full bg-slate-100 rounded-sm overflow-hidden flex">
            {costBreakdown.map((item) => {
              const pct = grandCost > 0 ? (item.value / grandCost) * 100 : 0;
              return (
                <div
                  key={item.label}
                  className={`${item.color} h-full`}
                  style={{ width: `${pct}%` }}
                  title={`${item.label}: ${formatCurrency(item.value, 0)}`}
                />
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {costBreakdown.map((item) => {
              const pct = grandCost > 0 ? (item.value / grandCost) * 100 : 0;
              return (
                <div key={item.label} className="text-xs">
                  <div className="flex items-center gap-2 text-slate-600">
                    <span className={`inline-block h-2.5 w-2.5 rounded-xs ${item.color}`} />
                    <span className="truncate">{item.label}</span>
                  </div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                    {formatCurrency(item.value, 0)} ({formatNumber(pct, 1)}%)
                  </div>
                </div>
              );
            })}
          </div>
        </CollapsibleSection>
      )}

      {/* Production Logs Table */}
      {showProductionLogs && (
        <CollapsibleSection
          title="Partes Diarios de Maquinaria y Lotes"
          subtitle="Haga clic en las cabeceras para ordenar. Filas alternadas con tonos pastel tenues."
          icon={<Factory className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={`${sortedProductionLogs.length} partes`}
          headerActions={
            <>
              <PdfExportButton
                onExport={handleDownloadProductionPdf}
                label="Descargar PDF"
                theme="dark"
              />
              {!showCostStructure && permissions.create && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-md transition-colors whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Nuevo Parte de Producción</span>
                </button>
              )}
            </>
          }
          defaultOpen={false}
        >

        {/* Multi-Select Filter Bar */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar lote, equipo, acopio o notas..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 flex-[2]">
            <MultiSelectFilter
              options={[
                { value: 'Mañana', label: 'Mañana' },
                { value: 'Tarde', label: 'Tarde' },
                { value: 'Noche', label: 'Noche' },
              ]}
              selected={shiftFilter}
              onChange={setShiftFilter}
              allLabel="Todos los turnos"
              ariaLabel="Filtrar por turnos"
            />
            <MultiSelectFilter
              options={stockpileOptions}
              selected={stockpileFilter}
              onChange={setStockpileFilter}
              allLabel="Todos los acopios"
              ariaLabel="Filtrar por acopios"
            />
            <MultiSelectFilter
              options={machineOptions}
              selected={machineFilter}
              onChange={setMachineFilter}
              allLabel="Todos los equipos"
              ariaLabel="Filtrar por equipos"
            />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Desde fecha"
              className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-mono"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Hasta fecha"
              className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-mono"
            />
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setShiftFilter([]);
                setStockpileFilter([]);
                setMachineFilter([]);
                setDateFrom('');
                setDateTo('');
                setSearch('');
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
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th
                  onClick={() => handleSort('batch_code')}
                  className="py-2.5 px-4 cursor-pointer hover:bg-slate-100 transition-colors select-none"
                >
                  Lote · Fecha {sortField === 'batch_code' && (sortDir === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleSort('shift')}
                  className="py-2.5 px-4 cursor-pointer hover:bg-slate-100 transition-colors select-none"
                >
                  Turno {sortField === 'shift' && (sortDir === 'asc' ? '▲' : '▼')}
                </th>
                <th className="py-2.5 px-4">Equipo / Línea</th>
                <th className="py-2.5 px-4">Acopio Destino</th>
                <th
                  onClick={() => handleSort('tons_produced')}
                  className="py-2.5 px-4 text-right cursor-pointer hover:bg-slate-100 transition-colors select-none"
                >
                  Producción {sortField === 'tons_produced' && (sortDir === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleSort('operating_hours')}
                  className="py-2.5 px-4 text-right cursor-pointer hover:bg-slate-100 transition-colors select-none"
                >
                  Horas {sortField === 'operating_hours' && (sortDir === 'asc' ? '▲' : '▼')}
                </th>
                <th className="py-2.5 px-4 text-right">Coste Total</th>
                <th className="py-2.5 px-4 text-right">Coste / t</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {sortedProductionLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-sm text-slate-500">
                    No existen partes de producción para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                sortedProductionLogs.map((log) => {
                const sp = data.stockpiles.find((s) => s.id === log.stockpile_id);
                const total = calcProductionTotalCost(log);
                const unitCost = log.tons_produced > 0 ? total / log.tons_produced : 0;
                const tph = log.operating_hours > 0 ? log.tons_produced / log.operating_hours : 0;
                return (
                  <tr key={log.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {log.batch_code}
                      </div>
                      <div className="font-mono text-xs text-slate-500 tabular-nums">
                        {formatDateEs(log.production_date)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{log.shift}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{log.primary_machine}</div>
                      {log.notes && (
                        <div className="text-xs text-slate-500 truncate max-w-xs">
                          {log.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {sp ? `${sp.code} · ${sp.material_name}` : `#${log.stockpile_id}`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      <div>{formatNumber(log.tons_produced, 0)} t</div>
                      <div className="text-xs text-slate-500">{formatNumber(tph, 1)} t/h</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatNumber(log.operating_hours, 1)} h
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(total, 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                      {formatCurrency(unitCost, 2)}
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

      {/* Modal: New Production Log */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Registrar Parte de Maquinaria y Costes
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código Lote
                  </label>
                  <input
                    required
                    value={form.batch_code}
                    onChange={(e) => setForm({ ...form, batch_code: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
                  <input
                    required
                    type="date"
                    value={form.production_date}
                    onChange={(e) => setForm({ ...form, production_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Turno</label>
                  <select
                    value={form.shift}
                    onChange={(e) => setForm({ ...form, shift: e.target.value as ShiftType })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="Mañana">Mañana</option>
                    <option value="Tarde">Tarde</option>
                    <option value="Noche">Noche</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Equipo / Línea de Planta
                  </label>
                  <input
                    required
                    value={form.primary_machine}
                    onChange={(e) => setForm({ ...form, primary_machine: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Acopio Destino
                  </label>
                  <select
                    value={form.stockpile_id}
                    onChange={(e) => setForm({ ...form, stockpile_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.stockpiles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.material_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Toneladas Producidas (t)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="1"
                    value={form.tons_produced}
                    onChange={(e) => setForm({ ...form, tons_produced: e.target.value })}
                    placeholder="950"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas de Operación
                  </label>
                  <input
                    required
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={form.operating_hours}
                    onChange={(e) => setForm({ ...form, operating_hours: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Desglose de Costes del Parte (€)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Energía / Diésel</label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={form.energy_cost_eur}
                      onChange={(e) => setForm({ ...form, energy_cost_eur: e.target.value })}
                      placeholder="1350"
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Voladura</label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={form.blasting_cost_eur}
                      onChange={(e) => setForm({ ...form, blasting_cost_eur: e.target.value })}
                      placeholder="1600"
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Desgaste piezas</label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={form.wear_parts_cost_eur}
                      onChange={(e) => setForm({ ...form, wear_parts_cost_eur: e.target.value })}
                      placeholder="750"
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Mano de Obra</label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={form.labor_cost_eur}
                      onChange={(e) => setForm({ ...form, labor_cost_eur: e.target.value })}
                      placeholder="1100"
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Mantenimiento</label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={form.maintenance_alloc_eur}
                      onChange={(e) => setForm({ ...form, maintenance_alloc_eur: e.target.value })}
                      placeholder="500"
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observaciones Técnicas
                </label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Incidencias de granulometría o paradas"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Guardar Parte'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
