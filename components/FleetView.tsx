'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CalendarRange,
  Check,
  RotateCcw,
  Search,
  Truck,
  X,
} from 'lucide-react';
import type {
  ErpSnapshot,
  FleetStatus,
  FleetUnit,
} from '@/lib/types';
import {
  CATEGORY_LABELS,
  CONTRACT_BILLING_LABELS,
  formatCurrency,
  formatDateEs,
  formatNumber,
  getDeadlineSeverity,
} from '@/lib/format';
import { downloadErpPdfReport } from '@/lib/pdf-reports';
import { CollapsibleSection } from './CollapsibleSection';
import { MultiSelectFilter } from './MultiSelectFilter';
import { PdfExportButton } from './PdfExportButton';
import { FleetStatusText, VehiclePhoto } from './StatusIndicator';

const FLEET_STATUS_LABELS: Record<FleetStatus, string> = {
  operativo: 'Operativo',
  mantenimiento: 'En mantenimiento',
  averia: 'Avería',
  baja: 'Baja',
};

export function FleetView({
  data,
  onSelectUnit,
}: {
  data: ErpSnapshot;
  onSelectUnit: (unit: FleetUnit) => void;
  onRefresh?: () => Promise<void>;
}) {
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [zoneFilter, setZoneFilter] = useState<string[]>([]);
  const [fuelFilter, setFuelFilter] = useState<string[]>([]);
  const [search, setSearch] = useState('');

  const zoneOptions = useMemo(() => {
    const zones = Array.from(
      new Set(data.fleetUnits.map((u) => u.quarry_zone).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, 'es'));
    return zones.map((z) => ({ value: z, label: z }));
  }, [data.fleetUnits]);

  const fuelOptions = useMemo(() => {
    const fuels = Array.from(
      new Set(data.fleetUnits.map((u) => u.fuel_type).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, 'es'));
    return fuels.map((f) => ({ value: f, label: f }));
  }, [data.fleetUnits]);

  const filteredUnits = data.fleetUnits.filter((u) => {
    if (categoryFilter.length > 0 && !categoryFilter.includes(u.category)) return false;
    if (statusFilter.length > 0 && !statusFilter.includes(u.status)) return false;
    if (zoneFilter.length > 0 && !zoneFilter.includes(u.quarry_zone)) return false;
    if (fuelFilter.length > 0 && !fuelFilter.includes(u.fuel_type)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.internal_code.toLowerCase().includes(q) ||
      u.brand_model.toLowerCase().includes(q) ||
      u.license_plate.toLowerCase().includes(q) ||
      u.vin_chassis.toLowerCase().includes(q) ||
      u.assigned_driver.toLowerCase().includes(q) ||
      (u.contract_provider ?? '').toLowerCase().includes(q)
    );
  });

  const hasActiveFilters =
    categoryFilter.length > 0 ||
    statusFilter.length > 0 ||
    zoneFilter.length > 0 ||
    fuelFilter.length > 0 ||
    Boolean(search.trim());

  async function handleDownloadFleetPdf() {
    const unitCosts = new Map<number, number>();
    let totalCostAll = 0;
    for (const u of filteredUnits) {
      const mCost = data.maintenanceTasks
        .filter((t) => t.unit_id === u.id)
        .reduce((a, t) => a + t.parts_cost_eur + t.labor_cost_eur, 0);
      const fCost = data.fuelMileageLogs
        .filter((f) => f.unit_id === u.id)
        .reduce((a, f) => a + f.total_fuel_cost_eur + f.other_expense_eur, 0);
      const sum = mCost + fCost;
      unitCosts.set(u.id, sum);
      totalCostAll += sum;
    }

    const activeCount = filteredUnits.filter((u) => u.status === 'operativo').length;
    const maintCount = filteredUnits.filter(
      (u) => u.status === 'mantenimiento' || u.status === 'averia',
    ).length;

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Listado de Parque de Vehículos y Maquinaria Móvil',
      subtitle: 'Inventario técnico de flota, matrículas, asignación operativa y coste acumulado',
      fileName: 'informe_flota_vehiculos',
      orientation: 'landscape',
      filters: [
        {
          label: 'Categorías',
          value: categoryFilter
            .map((c) => CATEGORY_LABELS[c as keyof typeof CATEGORY_LABELS] ?? c)
            .join(', '),
        },
        {
          label: 'Estados',
          value: statusFilter
            .map((s) => FLEET_STATUS_LABELS[s as FleetStatus] ?? s)
            .join(', '),
        },
        { label: 'Zonas', value: zoneFilter.join(', ') },
        { label: 'Combustible', value: fuelFilter.join(', ') },
        { label: 'Búsqueda', value: search.trim() },
      ],
      stats: [
        { label: 'Unidades Listadas', value: String(filteredUnits.length) },
        { label: 'Operativas', value: String(activeCount) },
        { label: 'Taller / Avería', value: String(maintCount) },
        { label: 'Gasto Acumulado', value: formatCurrency(totalCostAll, 0) },
      ],
      columns: [
        { header: 'Código', width: 20 },
        { header: 'Categoría', width: 24 },
        { header: 'Marca / Modelo' },
        { header: 'Matrícula', width: 24 },
        { header: 'Conductor / Prov.' },
        { header: 'Zona' },
        { header: 'Km / Horas', align: 'right', width: 28 },
        { header: 'Estado', width: 24 },
        { header: 'Gasto Acum.', align: 'right', width: 24 },
      ],
      rows: filteredUnits.map((u) => [
        u.internal_code,
        CATEGORY_LABELS[u.category],
        u.brand_model,
        u.license_plate,
        u.contract_provider ? `${u.assigned_driver} (${u.contract_provider})` : u.assigned_driver,
        u.quarry_zone,
        `${formatNumber(u.current_km, 0)} km / ${formatNumber(u.current_hours, 0)} h`,
        FLEET_STATUS_LABELS[u.status],
        formatCurrency(unitCosts.get(u.id) ?? 0, 0),
      ]),
      totalsRow: [
        `TOTAL (${filteredUnits.length})`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        formatCurrency(totalCostAll, 0),
      ],
    });
  }

  return (
    <div className="space-y-6">
      <CollapsibleSection
        title="Parque de Vehículos y Maquinaria Móvil"
        subtitle="Ficha técnica por matrícula, bastidor, conductor asignado, zona y estado de operatividad"
        icon={<Truck className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        badge={`${filteredUnits.length} unidades listadas`}
        headerActions={
          <PdfExportButton
            onExport={handleDownloadFleetPdf}
            label="Descargar PDF"
            theme="dark"
          />
        }
        defaultOpen={false}
        contentClassName="p-5 space-y-5 bg-slate-50/50 rounded-b-lg"
      >
        {/* Toolbar with Multi-Select Filters */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search
                className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar matrícula, bastidor (VIN), modelo, conductor o proveedor..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter([]);
                  setStatusFilter([]);
                  setZoneFilter([]);
                  setFuelFilter([]);
                  setSearch('');
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
            <MultiSelectFilter
              options={[
                { value: 'coche', label: 'Coches' },
                { value: 'furgoneta', label: 'Furgonetas' },
                { value: 'camion', label: 'Camiones' },
                { value: 'maquina', label: 'Máquinas' },
                { value: 'alquiler', label: 'Alquiler' },
                { value: 'contrata', label: 'Contrata' },
              ]}
              selected={categoryFilter}
              onChange={setCategoryFilter}
              allLabel="Todas las categorías"
              ariaLabel="Filtrar flota por categorías"
            />
            <MultiSelectFilter
              options={[
                { value: 'operativo', label: 'Operativo' },
                { value: 'mantenimiento', label: 'En mantenimiento' },
                { value: 'averia', label: 'Avería' },
                { value: 'baja', label: 'Baja' },
              ]}
              selected={statusFilter}
              onChange={setStatusFilter}
              allLabel="Todos los estados"
              ariaLabel="Filtrar flota por estado"
            />
            <MultiSelectFilter
              options={zoneOptions}
              selected={zoneFilter}
              onChange={setZoneFilter}
              allLabel="Todas las zonas"
              ariaLabel="Filtrar flota por zona"
            />
            <MultiSelectFilter
              options={fuelOptions}
              selected={fuelFilter}
              onChange={setFuelFilter}
              allLabel="Todos los combustibles"
              ariaLabel="Filtrar flota por combustible"
            />
          </div>
        </div>

        {/* Unified Fleet Cards Grid */}
        {filteredUnits.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
            No se encontraron vehículos o máquinas con los filtros actuales.
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredUnits.map((unit) => {
            const unitTasks = data.maintenanceTasks.filter((t) => t.unit_id === unit.id);
            const openTasks = unitTasks.filter((t) => t.status !== 'completado').length;
            const unitCost =
              unitTasks.reduce((a, t) => a + t.parts_cost_eur + t.labor_cost_eur, 0) +
              data.fuelMileageLogs
                .filter((f) => f.unit_id === unit.id)
                .reduce((a, f) => a + f.total_fuel_cost_eur + f.other_expense_eur, 0);

            const urgentDl = data.complianceDeadlines
              .filter((d) => d.unit_id === unit.id)
              .map((d) => ({ d, sev: getDeadlineSeverity(d) }))
              .find((x) => x.sev.level !== 'vigente');

            return (
              <div
                key={unit.id}
                className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col justify-between hover:border-slate-300 transition-colors"
              >
                <div>
                  <div className="relative">
                    <VehiclePhoto
                      src={unit.image_url}
                      alt={unit.brand_model}
                      category={unit.category}
                      code={unit.internal_code}
                      className="h-44 w-full"
                    />
                  </div>

                  <div className="p-5">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-mono font-medium text-slate-700 flex items-center gap-1.5 flex-wrap">
                        <span>{unit.internal_code}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] font-sans font-semibold ${
                            unit.category === 'alquiler'
                              ? 'bg-sky-100 text-sky-800 border border-sky-200'
                              : unit.category === 'contrata'
                                ? 'bg-violet-100 text-violet-800 border border-violet-200'
                                : 'text-slate-600'
                          }`}
                        >
                          {CATEGORY_LABELS[unit.category]}
                        </span>
                      </span>
                      <FleetStatusText status={unit.status} />
                    </div>

                    <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                      {unit.brand_model}
                    </h3>

                    <div className="mt-2 text-xs text-slate-600 font-mono space-y-0.5">
                      <div>
                        Matrícula: <span className="font-semibold text-slate-900">{unit.license_plate}</span>
                      </div>
                      <div className="truncate">
                        Bastidor: <span className="text-slate-700">{unit.vin_chassis}</span>
                      </div>
                    </div>

                    {(unit.category === 'alquiler' || unit.category === 'contrata') && (
                      <div
                        className={`mt-3 p-3 rounded-md border text-xs space-y-1.5 ${
                          unit.category === 'alquiler'
                            ? 'bg-sky-50/70 border-sky-200'
                            : 'bg-violet-50/70 border-violet-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 flex items-center gap-1.5 truncate">
                            {unit.category === 'alquiler' ? (
                              <CalendarRange className="h-3.5 w-3.5 text-sky-700 shrink-0" aria-hidden="true" />
                            ) : (
                              <Briefcase className="h-3.5 w-3.5 text-violet-700 shrink-0" aria-hidden="true" />
                            )}
                            <span className="truncate">
                              {unit.contract_provider ||
                                (unit.category === 'alquiler'
                                  ? 'Contrato de alquiler'
                                  : 'Contrato de contrata')}
                            </span>
                          </span>
                          {unit.contract_rate_eur !== undefined && unit.contract_rate_eur > 0 && (
                            <span className="font-mono font-bold text-slate-900 whitespace-nowrap shrink-0">
                              {formatCurrency(unit.contract_rate_eur, 0)}{' '}
                              {CONTRACT_BILLING_LABELS[unit.contract_billing_unit ?? 'mes']}
                            </span>
                          )}
                        </div>
                        {(unit.contract_start_date || unit.contract_end_date) && (
                          <div className="font-mono text-[11px] text-slate-600">
                            Período: {formatDateEs(unit.contract_start_date)} →{' '}
                            {formatDateEs(unit.contract_end_date)}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
                          {unit.category === 'contrata' && (
                            <>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium ${
                                  unit.includes_driver
                                    ? 'bg-emerald-100/80 text-emerald-800'
                                    : 'bg-white/80 text-slate-500 border border-slate-200'
                                }`}
                              >
                                {unit.includes_driver ? (
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <X className="h-3 w-3" aria-hidden="true" />
                                )}
                                <span>Conductor</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium ${
                                  unit.includes_fuel
                                    ? 'bg-emerald-100/80 text-emerald-800'
                                    : 'bg-white/80 text-slate-500 border border-slate-200'
                                }`}
                              >
                                {unit.includes_fuel ? (
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <X className="h-3 w-3" aria-hidden="true" />
                                )}
                                <span>Combustible</span>
                              </span>
                            </>
                          )}
                          {unit.category === 'alquiler' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium bg-sky-100/80 text-sky-800">
                              <Check className="h-3 w-3" aria-hidden="true" />
                              <span>Solo vehículo</span>
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium ${
                              unit.includes_repairs
                                ? 'bg-emerald-100/80 text-emerald-800'
                                : 'bg-white/80 text-slate-500 border border-slate-200'
                            }`}
                          >
                            {unit.includes_repairs ? (
                              <Check className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <X className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>Reparaciones</span>
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 block">Conductor / Zona</span>
                        <span className="text-slate-800 font-medium truncate block">
                          {unit.assigned_driver}
                        </span>
                        <span className="text-slate-500 truncate block">{unit.quarry_zone}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 block">Uso y Coste Acum.</span>
                        <span className="font-mono font-medium text-slate-900 tabular-nums block">
                          {formatNumber(unit.current_km, 0)} km · {formatNumber(unit.current_hours, 0)} h
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums block">
                          Gasto: {formatCurrency(unitCost, 0)}
                        </span>
                      </div>
                    </div>

                    {(urgentDl || openTasks > 0) && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        {urgentDl ? (
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              urgentDl.sev.level === 'vencido'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {urgentDl.d.deadline_type}: {urgentDl.sev.label}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-500">Plazos legales al día</span>
                        )}
                        {openTasks > 0 && (
                          <span className="font-mono text-amber-700 font-medium">
                            {openTasks} tarea(s) taller
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-xs text-slate-500">{unit.fuel_type}</span>
                  <button
                    type="button"
                    onClick={() => onSelectUnit(unit)}
                    className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    Abrir Ficha Unificada
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </CollapsibleSection>
    </div>
  );
}
