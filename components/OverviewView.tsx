'use client';

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Download,
  Factory,
  Layers,
  Truck,
} from 'lucide-react';
import type { ErpSnapshot, FleetUnit } from '@/lib/types';
import {
  calcProductionTotalCost,
  CATEGORY_LABELS,
  formatCurrency,
  formatDateEs,
  formatNumber,
  getDeadlineSeverity,
} from '@/lib/format';
import { FleetStatusText } from './StatusIndicator';

export type NavTab =
  | 'resumen'
  | 'maquinaria'
  | 'inventario'
  | 'flota'
  | 'presencia'
  | 'administracion';

export function OverviewView({
  data,
  onNavigate,
  onSelectUnit,
}: {
  data: ErpSnapshot;
  onNavigate: (tab: NavTab, subTab?: string) => void;
  onSelectUnit: (unit: FleetUnit) => void;
}) {
  const totalTons = data.stockpiles.reduce((acc, s) => acc + s.current_tons, 0);
  const totalStockValue = data.stockpiles.reduce(
    (acc, s) => acc + s.current_tons * s.unit_price_eur,
    0,
  );
  const lowStockpiles = data.stockpiles.filter(
    (s) => s.current_tons <= s.min_alert_tons,
  );

  const totalProdTons = data.productionLogs.reduce(
    (acc, p) => acc + p.tons_produced,
    0,
  );
  const totalProdCost = data.productionLogs.reduce(
    (acc, p) => acc + calcProductionTotalCost(p),
    0,
  );
  const avgProdCostPerTon = totalProdTons > 0 ? totalProdCost / totalProdTons : 0;

  const operationalUnits = data.fleetUnits.filter(
    (u) => u.status === 'operativo',
  ).length;
  const issueUnits = data.fleetUnits.filter(
    (u) => u.status === 'averia' || u.status === 'mantenimiento',
  );

  const urgentDeadlines = data.complianceDeadlines
    .map((d) => ({
      deadline: d,
      severity: getDeadlineSeverity(d),
      unit: data.fleetUnits.find((u) => u.id === d.unit_id),
    }))
    .filter((item) => item.severity.level !== 'vigente')
    .sort((a, b) => a.severity.daysLeft - b.severity.daysLeft);

  const totalFuelExpenses = data.fuelMileageLogs.reduce(
    (acc, l) => acc + l.total_fuel_cost_eur + l.other_expense_eur,
    0,
  );
  const totalMaintExpenses = data.maintenanceTasks.reduce(
    (acc, t) => acc + t.parts_cost_eur + t.labor_cost_eur,
    0,
  );

  return (
    <div className="space-y-6">
      {/* KPI Strip — 4 columns */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Existencias en Acopios</span>
            <Layers className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatNumber(totalTons, 0)} t
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Valoración venta: {formatCurrency(totalStockValue, 0)} · {data.stockpiles.length} acopios
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Coste Medio Producción</span>
            <Factory className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatCurrency(avgProdCostPerTon, 2)} / t
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {formatNumber(totalProdTons, 0)} t trituradas · {data.productionLogs.length} partes
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Disponibilidad de Flota</span>
            <Truck className="h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {operationalUnits} / {data.fleetUnits.length} activas
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Gasto flota reg.: {formatCurrency(totalFuelExpenses + totalMaintExpenses, 0)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Alertas Plazos y Stock</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
            {urgentDeadlines.length + lowStockpiles.length} avisos
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {urgentDeadlines.length} ITV/seguros · {lowStockpiles.length} acopio bajo mínimo
          </p>
        </div>
      </section>

      {/* Main Split: Alerts & Active Fleet */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Operational Alerts */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Avisos de Vencimientos y Stock Mínimo
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ITV, seguros, tarjetas y acopios que requieren atención antes de fecha límite
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('flota', 'mantenimiento')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 hover:text-amber-800 whitespace-nowrap shrink-0"
            >
              <span>Ver plazos</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {urgentDeadlines.length === 0 && lowStockpiles.length === 0 && (
              <div className="px-5 py-8 text-center text-sm text-slate-500">
                <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto mb-2" />
                Todos los plazos legales y niveles de acopio se encuentran dentro de margen.
              </div>
            )}

            {urgentDeadlines.map(({ deadline, severity, unit }) => (
              <div
                key={`dl-${deadline.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                    <span>{deadline.deadline_type}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono text-xs text-slate-600">
                      {unit ? `${unit.internal_code} (${unit.license_plate})` : `Unidad #${deadline.unit_id}`}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {deadline.issuer} · Ref. {deadline.reference_number} · Vence {formatDateEs(deadline.due_date)}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums ${
                      severity.level === 'vencido' ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{severity.label}</span>
                  </span>
                  {unit && (
                    <button
                      type="button"
                      onClick={() => onSelectUnit(unit)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap"
                    >
                      Abrir ficha
                    </button>
                  )}
                </div>
              </div>
            ))}

            {lowStockpiles.map((sp) => (
              <div
                key={`sp-${sp.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                    <span>Stock bajo mínimo: {sp.material_name}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono text-xs text-slate-600">{sp.code}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Actual: {formatNumber(sp.current_tons, 0)} t / Mínimo alerta: {formatNumber(sp.min_alert_tons, 0)} t · {sp.zone_location}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('inventario')}
                  className="px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 whitespace-nowrap shrink-0"
                >
                  Gestionar acopio
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Units in Workshop / Breakdown + MariaDB Export */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Flota en Taller o Avería
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Unidades con intervención activa o incidencia reportada
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('flota', 'unidades')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <span>Toda la flota</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {issueUnits.length === 0 ? (
                <div className="px-5 py-6 text-sm text-slate-500">
                  Toda la flota se encuentra operativa sin incidencias abiertas.
                </div>
              ) : (
                issueUnits.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => onSelectUnit(u)}
                    className="w-full text-left px-5 py-3.5 hover:bg-slate-50 transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {u.brand_model}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 font-mono">
                        {u.internal_code} · {u.license_plate} · {CATEGORY_LABELS[u.category]}
                      </p>
                      {u.daily_notes && (
                        <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                          {u.daily_notes}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 pt-0.5">
                      <FleetStatusText status={u.status} />
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* MariaDB Host Deployment Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <Database className="h-4 w-4 text-slate-600" aria-hidden="true" />
                  <span>Despliegue en Servidor MariaDB</span>
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {data.storageEngine === 'mariadb'
                    ? 'Conectado a su instancia MariaDB mediante variables de entorno del servidor.'
                    : 'Modo vista previa activo. Para conectar a su servidor MariaDB alojado, importe el esquema SQL y defina MARIADB_HOST, MARIADB_PORT, MARIADB_USER, MARIADB_PASSWORD y MARIADB_DATABASE en su host.'}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <a
                href="/api/erp/schema"
                download="schema_mariadb.sql"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Descargar schema_mariadb.sql</span>
              </a>
              <span className="text-xs text-slate-500 font-mono">
                11 tablas InnoDB · utf8mb4
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Recent Stockpiles Snapshot */}
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Resumen de Acopios y Márgenes
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Estado volumétrico y económico por granulometría
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inventario')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 hover:text-amber-800 whitespace-nowrap shrink-0"
          >
            <span>Ir a inventario</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Código</th>
                <th className="py-2.5 px-4">Material</th>
                <th className="py-2.5 px-4">Ubicación</th>
                <th className="py-2.5 px-4 text-right">Existencias</th>
                <th className="py-2.5 px-4 text-right">Capacidad</th>
                <th className="py-2.5 px-4 text-right">Coste / t</th>
                <th className="py-2.5 px-4 text-right">PVP / t</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data.stockpiles.map((sp) => {
                const isLow = sp.current_tons <= sp.min_alert_tons;
                return (
                  <tr key={sp.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-700">
                      {sp.code}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {sp.material_name}
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        · {sp.granulometry}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {sp.zone_location}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        isLow ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {formatNumber(sp.current_tons, 0)} t
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                      {formatNumber(sp.max_capacity_tons, 0)} t
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatCurrency(sp.unit_cost_eur, 2)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(sp.unit_price_eur, 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
