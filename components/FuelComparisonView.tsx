'use client';

import { useMemo, useState } from 'react';
import { BarChart3, Fuel, Plus, RotateCcw, X } from 'lucide-react';
import type { ErpSnapshot, FleetUnit, ModulePermissions } from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import {
  CATEGORY_LABELS,
  formatCurrency,
  formatDateEs,
  formatNumber,
} from '@/lib/format';
import { downloadErpPdfReport } from '@/lib/pdf-reports';
import { CollapsibleSection } from './CollapsibleSection';
import { MultiSelectFilter } from './MultiSelectFilter';
import { PdfExportButton } from './PdfExportButton';

interface UnitAggregatedMetrics {
  unit: FleetUnit;
  kmTraveled: number;
  hoursWorked: number;
  fuelLiters: number;
  fuelCost: number;
  otherCost: number;
  maintCost: number;
  deadlineCost: number;
  totalCost: number;
  litersPer100Km: number | null;
  litersPerHour: number | null;
  costPerHour: number | null;
  costPerKm: number | null;
}

export function FuelComparisonView({
  data,
  onSelectUnit,
  onRefresh,
  permissions = { read: true, create: true, modify: true },
}: {
  data: ErpSnapshot;
  onSelectUnit: (unit: FleetUnit) => void;
  onRefresh: () => Promise<void>;
  permissions?: ModulePermissions;
}) {
  const [unitFilter, setUnitFilter] = useState<string[]>([]);
  const [driverFilter, setDriverFilter] = useState<string[]>([]);
  const [fuelDateFrom, setFuelDateFrom] = useState('');
  const [fuelDateTo, setFuelDateTo] = useState('');
  const [compareCategories, setCompareCategories] = useState<string[]>([]);
  const [selectedCompareIds, setSelectedCompareIds] = useState<number[]>(
    data.fleetUnits.map((u) => u.id),
  );
  const [showFuelModal, setShowFuelModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [fuelForm, setFuelForm] = useState({
    unit_id: String(data.fleetUnits[0]?.id ?? ''),
    log_date: '2026-12-15',
    odometer_km: '',
    km_traveled: '',
    engine_hours: '',
    hours_worked: '8',
    fuel_liters: '',
    fuel_price_eur_l: '1.14',
    other_expense_eur: '0',
    driver_name: data.fleetUnits[0]?.assigned_driver ?? '',
    notes: '',
  });

  // Aggregate per unit across Fuel + Maintenance + Deadlines
  const unitStats: UnitAggregatedMetrics[] = data.fleetUnits.map((unit) => {
    const logs = data.fuelMileageLogs.filter((l) => l.unit_id === unit.id);
    const maint = data.maintenanceTasks.filter((t) => t.unit_id === unit.id);
    const deadlines = data.complianceDeadlines.filter((d) => d.unit_id === unit.id);

    const kmTraveled = logs.reduce((a, l) => a + l.km_traveled, 0);
    const hoursWorked = logs.reduce((a, l) => a + l.hours_worked, 0);
    const fuelLiters = logs.reduce((a, l) => a + l.fuel_liters, 0);
    const fuelCost = logs.reduce((a, l) => a + l.total_fuel_cost_eur, 0);
    const otherCost = logs.reduce((a, l) => a + l.other_expense_eur, 0);
    const maintCost = maint.reduce((a, t) => a + t.parts_cost_eur + t.labor_cost_eur, 0);
    const deadlineCost = deadlines.reduce((a, d) => a + d.annual_cost_eur, 0);
    const totalCost = fuelCost + otherCost + maintCost + deadlineCost;

    return {
      unit,
      kmTraveled,
      hoursWorked,
      fuelLiters,
      fuelCost,
      otherCost,
      maintCost,
      deadlineCost,
      totalCost,
      litersPer100Km: kmTraveled > 0 ? (fuelLiters / kmTraveled) * 100 : null,
      litersPerHour: hoursWorked > 0 ? fuelLiters / hoursWorked : null,
      costPerHour: hoursWorked > 0 ? totalCost / hoursWorked : null,
      costPerKm: kmTraveled > 0 ? totalCost / kmTraveled : null,
    };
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

  const driverOptions = useMemo(() => {
    const names = Array.from(
      new Set(data.fuelMileageLogs.map((l) => l.driver_name).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, 'es'));
    return names.map((n) => ({ value: n, label: n }));
  }, [data.fuelMileageLogs]);

  const comparableStats = unitStats.filter((s) => {
    if (compareCategories.length > 0 && !compareCategories.includes(s.unit.category)) {
      return false;
    }
    return selectedCompareIds.includes(s.unit.id);
  });

  const maxTotalCost = Math.max(1, ...comparableStats.map((s) => s.totalCost));

  const filteredLogs = data.fuelMileageLogs.filter((l) => {
    if (unitFilter.length > 0 && !unitFilter.includes(String(l.unit_id))) return false;
    if (driverFilter.length > 0 && !driverFilter.includes(l.driver_name)) return false;
    if (fuelDateFrom && l.log_date < fuelDateFrom) return false;
    if (fuelDateTo && l.log_date > fuelDateTo) return false;
    return true;
  });

  function toggleCompareUnit(id: number) {
    setSelectedCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleDownloadComparisonPdf() {
    const sumKm = comparableStats.reduce((a, s) => a + s.kmTraveled, 0);
    const sumH = comparableStats.reduce((a, s) => a + s.hoursWorked, 0);
    const sumL = comparableStats.reduce((a, s) => a + s.fuelLiters, 0);
    const sumFuel = comparableStats.reduce((a, s) => a + s.fuelCost, 0);
    const sumMaint = comparableStats.reduce((a, s) => a + s.maintCost, 0);
    const sumOther = comparableStats.reduce((a, s) => a + s.deadlineCost + s.otherCost, 0);
    const sumTotal = comparableStats.reduce((a, s) => a + s.totalCost, 0);

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Comparativa de Kilómetros, Combustible y Costes de Flota',
      subtitle: 'Resumen acumulado por unidad de combustible, taller, seguros, ITV y otros gastos',
      fileName: 'informe_comparativa_flota',
      orientation: 'landscape',
      filters: [
        {
          label: 'Categorías',
          value: compareCategories
            .map((c) => CATEGORY_LABELS[c as keyof typeof CATEGORY_LABELS] ?? c)
            .join(', '),
        },
        {
          label: 'Unidades Seleccionadas',
          value: comparableStats.map((s) => s.unit.internal_code).join(', '),
        },
      ],
      stats: [
        { label: 'Unidades Comparadas', value: String(comparableStats.length) },
        { label: 'Litros Totales', value: `${formatNumber(sumL, 1)} L` },
        { label: 'Combustible', value: formatCurrency(sumFuel, 0) },
        { label: 'Taller / Mant.', value: formatCurrency(sumMaint, 0) },
        { label: 'Coste Total Flota', value: formatCurrency(sumTotal, 0) },
      ],
      columns: [
        { header: 'Unidad · Matrícula' },
        { header: 'Categoría', width: 24 },
        { header: 'Km Reg.', align: 'right', width: 22 },
        { header: 'Horas', align: 'right', width: 18 },
        { header: 'Litros', align: 'right', width: 22 },
        { header: 'Consumo', align: 'right', width: 24 },
        { header: 'Combustible', align: 'right', width: 24 },
        { header: 'Taller', align: 'right', width: 22 },
        { header: 'Seg/ITV/Otros', align: 'right', width: 24 },
        { header: 'Coste Total', align: 'right', width: 26 },
      ],
      rows: comparableStats.map((st) => [
        `${st.unit.internal_code} · ${st.unit.license_plate} (${st.unit.brand_model})`,
        CATEGORY_LABELS[st.unit.category],
        `${formatNumber(st.kmTraveled, 0)} km`,
        `${formatNumber(st.hoursWorked, 1)} h`,
        `${formatNumber(st.fuelLiters, 1)} L`,
        st.litersPer100Km !== null
          ? `${formatNumber(st.litersPer100Km, 1)} L/100`
          : st.litersPerHour !== null
            ? `${formatNumber(st.litersPerHour, 1)} L/h`
            : '—',
        formatCurrency(st.fuelCost, 0),
        formatCurrency(st.maintCost, 0),
        formatCurrency(st.deadlineCost + st.otherCost, 0),
        formatCurrency(st.totalCost, 0),
      ]),
      totalsRow: [
        `TOTAL (${comparableStats.length})`,
        '',
        `${formatNumber(sumKm, 0)} km`,
        `${formatNumber(sumH, 1)} h`,
        `${formatNumber(sumL, 1)} L`,
        '',
        formatCurrency(sumFuel, 0),
        formatCurrency(sumMaint, 0),
        formatCurrency(sumOther, 0),
        formatCurrency(sumTotal, 0),
      ],
    });
  }

  async function handleDownloadFuelHistoryPdf() {
    const sumKm = filteredLogs.reduce((a, l) => a + l.km_traveled, 0);
    const sumH = filteredLogs.reduce((a, l) => a + l.hours_worked, 0);
    const sumL = filteredLogs.reduce((a, l) => a + l.fuel_liters, 0);
    const sumFuel = filteredLogs.reduce((a, l) => a + l.total_fuel_cost_eur, 0);
    const sumOther = filteredLogs.reduce((a, l) => a + l.other_expense_eur, 0);
    const unitLabels = unitFilter
      .map((id) => {
        const u = data.fleetUnits.find((x) => String(x.id) === id);
        return u ? `${u.internal_code} (${u.license_plate})` : id;
      })
      .join(', ');

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Histórico de Repostajes, Kilómetros y Gastos de Flota',
      subtitle: 'Detalle de consumos individuales, recorridos, horas trabajadas y gastos asociados',
      fileName: 'informe_historico_repostajes',
      orientation: 'landscape',
      filters: [
        { label: 'Unidades', value: unitLabels },
        { label: 'Operadores', value: driverFilter.join(', ') },
        {
          label: 'Periodo',
          value:
            fuelDateFrom || fuelDateTo
              ? `${fuelDateFrom ? formatDateEs(fuelDateFrom) : 'Inicio'} a ${fuelDateTo ? formatDateEs(fuelDateTo) : 'Actualidad'}`
              : '',
        },
      ],
      stats: [
        { label: 'Registros', value: String(filteredLogs.length) },
        { label: 'Km / Horas', value: `${formatNumber(sumKm, 0)} km · ${formatNumber(sumH, 1)} h` },
        { label: 'Litros Totales', value: `${formatNumber(sumL, 1)} L` },
        { label: 'Coste Combustible', value: formatCurrency(sumFuel, 2) },
        { label: 'Otros Gastos', value: formatCurrency(sumOther, 2) },
      ],
      columns: [
        { header: 'Fecha', width: 22 },
        { header: 'Unidad' },
        { header: 'Operador / Notas' },
        { header: 'Km Rec.', align: 'right', width: 22 },
        { header: 'Horas', align: 'right', width: 18 },
        { header: 'Litros', align: 'right', width: 20 },
        { header: '€/L', align: 'right', width: 18 },
        { header: 'Combustible', align: 'right', width: 26 },
        { header: 'Otros Gastos', align: 'right', width: 24 },
      ],
      rows: filteredLogs.map((log) => {
        const u = data.fleetUnits.find((x) => x.id === log.unit_id);
        return [
          formatDateEs(log.log_date),
          u ? `${u.internal_code} · ${u.license_plate} (${u.brand_model})` : `#${log.unit_id}`,
          log.notes ? `${log.driver_name} — ${log.notes}` : log.driver_name,
          `+${formatNumber(log.km_traveled, 0)} km`,
          `+${formatNumber(log.hours_worked, 1)} h`,
          `${formatNumber(log.fuel_liters, 1)} L`,
          `${formatNumber(log.fuel_price_eur_l, 3)} €`,
          formatCurrency(log.total_fuel_cost_eur, 2),
          formatCurrency(log.other_expense_eur, 2),
        ];
      }),
      totalsRow: [
        `TOTAL (${filteredLogs.length})`,
        '',
        '',
        `${formatNumber(sumKm, 0)} km`,
        `${formatNumber(sumH, 1)} h`,
        `${formatNumber(sumL, 1)} L`,
        '',
        formatCurrency(sumFuel, 2),
        formatCurrency(sumOther, 2),
      ],
    });
  }

  async function handleCreateFuel(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/fuel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fuelForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al registrar repostaje');
      setShowFuelModal(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Unit Comparison Controls */}
      <CollapsibleSection
        title="Comparativa de Kilómetros, Combustible y Costes entre Unidades"
        subtitle="Seleccione las unidades o categorías que desea comparar lado a lado"
        icon={<BarChart3 className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        badge={`${comparableStats.length} unidades`}
        headerActions={
          <>
            <MultiSelectFilter
              options={[
                { value: 'coche', label: 'Coches' },
                { value: 'furgoneta', label: 'Furgonetas' },
                { value: 'camion', label: 'Camiones' },
                { value: 'maquina', label: 'Máquinas' },
                { value: 'alquiler', label: 'Alquiler' },
                { value: 'contrata', label: 'Contrata' },
              ]}
              selected={compareCategories}
              onChange={setCompareCategories}
              allLabel="Todas las categorías"
              ariaLabel="Filtrar comparativa por categorías"
              theme="dark"
              align="right"
              className="w-52"
            />

            <PdfExportButton
              onExport={handleDownloadComparisonPdf}
              label="Descargar PDF"
              theme="dark"
            />

            {permissions.create && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setShowFuelModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Registrar Repostaje / Km</span>
              </button>
            )}
          </>
        }
        defaultOpen={false}
        contentClassName="px-5 pb-5 space-y-5"
      >

        {/* Selectable checkboxes for comparison */}
        <div className="mt-4 flex flex-wrap gap-2">
          {data.fleetUnits
            .filter(
              (u) => compareCategories.length === 0 || compareCategories.includes(u.category),
            )
            .map((u) => {
              const checked = selectedCompareIds.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggleCompareUnit(u.id)}
                  className={`px-3 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap ${
                    checked
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-mono">{u.internal_code}</span> · {u.license_plate}
                </button>
              );
            })}
        </div>

        {/* Visual Cost Comparison Bars */}
        {comparableStats.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500">
            Seleccione al menos una unidad para visualizar la comparativa.
          </div>
        ) : (
          <div className="mt-6 space-y-3.5">
            {comparableStats.map((st) => {
              const fuelPct = (st.fuelCost / maxTotalCost) * 100;
              const maintPct = (st.maintCost / maxTotalCost) * 100;
              const otherPct = ((st.otherCost + st.deadlineCost) / maxTotalCost) * 100;
              return (
                <div key={st.unit.id} className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => onSelectUnit(st.unit)}
                      className="font-medium text-slate-900 hover:text-amber-700 text-left"
                    >
                      <span className="font-mono font-semibold">{st.unit.internal_code}</span>{' '}
                      <span className="text-slate-400">·</span> {st.unit.brand_model}{' '}
                      <span className="font-mono text-slate-500">({st.unit.license_plate})</span>
                    </button>
                    <div className="font-mono tabular-nums text-slate-700">
                      <span className="font-semibold text-slate-900">
                        {formatCurrency(st.totalCost, 0)}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span>
                        {st.litersPerHour !== null
                          ? `${formatNumber(st.litersPerHour, 1)} L/h`
                          : '—'}
                      </span>
                      {st.litersPer100Km !== null && (
                        <>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span>{formatNumber(st.litersPer100Km, 1)} L/100km</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="h-3 w-full bg-slate-100 rounded-sm overflow-hidden flex">
                    <div
                      className="bg-amber-600 h-full"
                      style={{ width: `${fuelPct}%` }}
                      title={`Combustible: ${formatCurrency(st.fuelCost, 0)}`}
                    />
                    <div
                      className="bg-slate-800 h-full"
                      style={{ width: `${maintPct}%` }}
                      title={`Mantenimiento: ${formatCurrency(st.maintCost, 0)}`}
                    />
                    <div
                      className="bg-slate-400 h-full"
                      style={{ width: `${otherPct}%` }}
                      title={`Seguros / ITV / Otros: ${formatCurrency(st.otherCost + st.deadlineCost, 0)}`}
                    />
                  </div>
                </div>
              );
            })}

            <div className="pt-2 flex flex-wrap items-center gap-5 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-amber-600 rounded-xs inline-block" />
                Combustible
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-slate-800 rounded-xs inline-block" />
                Mantenimiento y Averías
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 bg-slate-400 rounded-xs inline-block" />
                ITV, Seguros y Otros Gastos
              </span>
            </div>
          </div>
        )}

        {/* Comparison Table */}
        {comparableStats.length > 0 && (
          <div className="mt-6 overflow-x-auto border-t border-slate-200 pt-4">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-3">Unidad · Matrícula</th>
                  <th className="py-2.5 px-3 text-right">Km Reg.</th>
                  <th className="py-2.5 px-3 text-right">Horas Reg.</th>
                  <th className="py-2.5 px-3 text-right">Litros</th>
                  <th className="py-2.5 px-3 text-right">Consumo</th>
                  <th className="py-2.5 px-3 text-right">Combustible</th>
                  <th className="py-2.5 px-3 text-right">Taller</th>
                  <th className="py-2.5 px-3 text-right">Seg/ITV/Otros</th>
                  <th className="py-2.5 px-3 text-right">Coste Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {comparableStats.map((st) => (
                  <tr key={st.unit.id} className="odd:bg-white even:bg-amber-50/60 hover:bg-amber-100/40 transition-colors">
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => onSelectUnit(st.unit)}
                        className="font-medium text-slate-900 hover:text-amber-700 text-left"
                      >
                        <span className="font-mono font-semibold">{st.unit.internal_code}</span> ·{' '}
                        {st.unit.license_plate}
                      </button>
                      <div className="text-slate-500">{CATEGORY_LABELS[st.unit.category]}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatNumber(st.kmTraveled, 0)} km
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatNumber(st.hoursWorked, 1)} h
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatNumber(st.fuelLiters, 1)} L
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {st.litersPer100Km !== null
                        ? `${formatNumber(st.litersPer100Km, 1)} L/100`
                        : st.litersPerHour !== null
                          ? `${formatNumber(st.litersPerHour, 1)} L/h`
                          : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(st.fuelCost, 0)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(st.maintCost, 0)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(st.deadlineCost + st.otherCost, 0)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(st.totalCost, 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleSection>

      {/* Fuel & Mileage Historical Ledger */}
      <CollapsibleSection
        title="Historial de Repostajes, Kilómetros y Gastos"
        subtitle="Consulte los consumos individuales y actualizaciones de odómetro/horómetro"
        icon={<Fuel className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        badge={`${filteredLogs.length} registros`}
        headerActions={
          <PdfExportButton
            onExport={handleDownloadFuelHistoryPdf}
            label="Descargar PDF"
            theme="dark"
          />
        }
        defaultOpen={false}
      >

        {/* Multi-Select Filter Bar for Fuel History */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 flex-1">
            <MultiSelectFilter
              options={unitOptions}
              selected={unitFilter}
              onChange={setUnitFilter}
              allLabel="Todas las unidades"
              ariaLabel="Filtrar repostajes por unidades"
            />
            <MultiSelectFilter
              options={driverOptions}
              selected={driverFilter}
              onChange={setDriverFilter}
              allLabel="Todos los operadores"
              ariaLabel="Filtrar repostajes por operadores"
            />
            <input
              type="date"
              value={fuelDateFrom}
              onChange={(e) => setFuelDateFrom(e.target.value)}
              aria-label="Repostajes desde fecha"
              className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-mono"
            />
            <input
              type="date"
              value={fuelDateTo}
              onChange={(e) => setFuelDateTo(e.target.value)}
              aria-label="Repostajes hasta fecha"
              className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-mono"
            />
          </div>
          {(unitFilter.length > 0 || driverFilter.length > 0 || fuelDateFrom || fuelDateTo) && (
            <button
              type="button"
              onClick={() => {
                setUnitFilter([]);
                setDriverFilter([]);
                setFuelDateFrom('');
                setFuelDateTo('');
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
                <th className="py-2.5 px-4">Fecha</th>
                <th className="py-2.5 px-4">Unidad</th>
                <th className="py-2.5 px-4">Operador</th>
                <th className="py-2.5 px-4 text-right">Recorrido / Horas</th>
                <th className="py-2.5 px-4 text-right">Litros · €/L</th>
                <th className="py-2.5 px-4 text-right">Combustible</th>
                <th className="py-2.5 px-4 text-right">Otros Gastos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredLogs.map((log) => {
                const unit = data.fleetUnits.find((u) => u.id === log.unit_id);
                return (
                  <tr key={log.id} className="odd:bg-white even:bg-amber-50/60 hover:bg-amber-100/40 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      {formatDateEs(log.log_date)}
                    </td>
                    <td className="py-2.5 px-4">
                      {unit ? (
                        <button
                          type="button"
                          onClick={() => onSelectUnit(unit)}
                          className="text-left hover:text-amber-700"
                        >
                          <div className="font-mono text-xs font-semibold text-slate-900">
                            {unit.internal_code} · {unit.license_plate}
                          </div>
                          <div className="text-xs text-slate-500">{unit.brand_model}</div>
                        </button>
                      ) : (
                        `#${log.unit_id}`
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">
                      <div>{log.driver_name}</div>
                      {log.notes && <div className="text-slate-400">{log.notes}</div>}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                      <div>+{formatNumber(log.km_traveled, 0)} km</div>
                      <div className="text-slate-500">+{formatNumber(log.hours_worked, 1)} h</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                      {formatNumber(log.fuel_liters, 1)} L · {formatNumber(log.fuel_price_eur_l, 3)} €
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(log.total_fuel_cost_eur, 2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatCurrency(log.other_expense_eur, 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Modal: Log Fuel & Mileage */}
      {showFuelModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Registrar Repostaje, Kilometraje y Gastos
              </h3>
              <button
                type="button"
                onClick={() => setShowFuelModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateFuel} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unidad</label>
                  <select
                    value={fuelForm.unit_id}
                    onChange={(e) => {
                      const u = data.fleetUnits.find((x) => x.id === Number(e.target.value));
                      setFuelForm({
                        ...fuelForm,
                        unit_id: e.target.value,
                        driver_name: u?.assigned_driver || fuelForm.driver_name,
                        odometer_km: u ? String(u.current_km) : fuelForm.odometer_km,
                        engine_hours: u ? String(u.current_hours) : fuelForm.engine_hours,
                      });
                    }}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
                  <input
                    required
                    type="date"
                    value={fuelForm.log_date}
                    onChange={(e) => setFuelForm({ ...fuelForm, log_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Km Recorridos en Periodo
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={fuelForm.km_traveled}
                    onChange={(e) => setFuelForm({ ...fuelForm, km_traveled: e.target.value })}
                    placeholder="220"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nuevo Odómetro Total (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={fuelForm.odometer_km}
                    onChange={(e) => setFuelForm({ ...fuelForm, odometer_km: e.target.value })}
                    placeholder="242070"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Trabajadas
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={fuelForm.hours_worked}
                    onChange={(e) => setFuelForm({ ...fuelForm, hours_worked: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nuevo Horómetro Total (h)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={fuelForm.engine_hours}
                    onChange={(e) => setFuelForm({ ...fuelForm, engine_hours: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Litros Repostados
                  </label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={fuelForm.fuel_liters}
                    onChange={(e) => setFuelForm({ ...fuelForm, fuel_liters: e.target.value })}
                    placeholder="185"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Precio (€/L)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.001"
                    min="0.1"
                    value={fuelForm.fuel_price_eur_l}
                    onChange={(e) =>
                      setFuelForm({ ...fuelForm, fuel_price_eur_l: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Otros Gastos (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={fuelForm.other_expense_eur}
                    onChange={(e) =>
                      setFuelForm({ ...fuelForm, other_expense_eur: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Conductor / Operador
                  </label>
                  <input
                    required
                    value={fuelForm.driver_name}
                    onChange={(e) => setFuelForm({ ...fuelForm, driver_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Notas</label>
                  <input
                    value={fuelForm.notes}
                    onChange={(e) => setFuelForm({ ...fuelForm, notes: e.target.value })}
                    placeholder="Surtidor planta / AdBlue"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowFuelModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Registrar Consumo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
