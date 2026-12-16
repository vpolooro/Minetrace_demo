'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Factory,
  Layers,
  Truck,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ErpSnapshot, FleetUnit, ModulePermissions } from '@/lib/types';
import {
  calcProductionTotalCost,
  CATEGORY_LABELS,
  formatCurrency,
  formatDateEs,
  formatNumber,
  getDeadlineSeverity,
} from '@/lib/format';
import { canViewSection } from '@/lib/permissions';
import { FleetStatusText } from './StatusIndicator';
import { WorkZonesRowMatrix } from './ZoneStripMatrix';

export type NavTab =
  | 'resumen'
  | 'maquinaria'
  | 'inventario'
  | 'flota'
  | 'presencia'
  | 'administracion';

type OverviewPanelKey = 'acopios' | 'produccion' | 'flota' | 'alertas';

export function OverviewView({
  data,
  onNavigate,
  onSelectUnit,
  permissions = { read: true, create: true, modify: true },
}: {
  data: ErpSnapshot;
  onNavigate: (tab: NavTab, subTab?: string) => void;
  onSelectUnit: (unit: FleetUnit) => void;
  permissions?: ModulePermissions;
}) {
  // All sections below the 4 KPI cards start hidden by default; multiple can be opened at once
  const [openPanels, setOpenPanels] = useState<Record<OverviewPanelKey, boolean>>({
    acopios: false,
    produccion: false,
    flota: false,
    alertas: false,
  });

  const togglePanel = (key: OverviewPanelKey) => {
    setOpenPanels((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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

  const showZonesMatrix = canViewSection(permissions, 'zonas_matriz');
  const showKpis = canViewSection(permissions, 'kpis');
  const showAlerts = canViewSection(permissions, 'alertas');
  const showFleetWorkshop = canViewSection(permissions, 'flota_taller');
  const showSqlCard = canViewSection(permissions, 'despliegue_sql');
  const showStockpilesSummary = canViewSection(permissions, 'resumen_acopios');

  const showRightSplit = showFleetWorkshop || showSqlCard;
  const showAnySplit = showAlerts || showRightSplit;
  const hasAnyVisibleSection =
    showZonesMatrix || showKpis || showAnySplit || showStockpilesSummary;

  const isAlertsVisible = openPanels.alertas && showAlerts;
  const isFleetVisible = openPanels.flota && showRightSplit;
  const isProdVisible = openPanels.produccion;
  const isStockpilesVisible = openPanels.acopios && showStockpilesSummary;

  return (
    <div className="space-y-6">
      {!hasAnyVisibleSection && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          No hay secciones visibles habilitadas para tu perfil en Resumen Operativo.
        </div>
      )}

      {/* Primera sección: Matriz de 1 fila con zonas de trabajo en zoom y globos */}
      {showZonesMatrix && (
        <WorkZonesRowMatrix
          data={data}
          defaultOpen={true}
          onOpenZoneMap={() => onNavigate('presencia', 'plano')}
        />
      )}

      {/* KPI Strip — 4 pastel interactive toggle cards */}
      {showKpis && (
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Card 1: Existencias en Acopios — Pastel Sky */}
          <div
            role="button"
            tabIndex={0}
            aria-expanded={openPanels.acopios}
            onClick={() => togglePanel('acopios')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                togglePanel('acopios');
              }
            }}
            className={`rounded-lg p-5 border transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
              openPanels.acopios
                ? 'bg-sky-100/90 border-sky-400 ring-2 ring-sky-300/70 shadow-sm'
                : 'bg-sky-50 border-sky-200 hover:bg-sky-100/70 hover:border-sky-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-sky-900/80">
              <span>Existencias en Acopios</span>
              <Layers className="h-4 w-4 text-sky-600" aria-hidden="true" />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {formatNumber(totalTons, 0)} t
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-sky-900/75 tabular-nums">
              <span className="truncate">
                Valoración: {formatCurrency(totalStockValue, 0)} · {data.stockpiles.length} acopios
              </span>
              <span className="inline-flex items-center gap-0.5 font-semibold text-sky-800 shrink-0">
                {openPanels.acopios ? (
                  <>
                    <span>Ocultar</span>
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <span>Abrir</span>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                )}
              </span>
            </div>
          </div>

          {/* Card 2: Coste Medio Producción — Pastel Emerald */}
          <div
            role="button"
            tabIndex={0}
            aria-expanded={openPanels.produccion}
            onClick={() => togglePanel('produccion')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                togglePanel('produccion');
              }
            }}
            className={`rounded-lg p-5 border transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              openPanels.produccion
                ? 'bg-emerald-100/90 border-emerald-400 ring-2 ring-emerald-300/70 shadow-sm'
                : 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100/70 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-900/80">
              <span>Coste Medio Producción</span>
              <Factory className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {formatCurrency(avgProdCostPerTon, 2)} / t
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-emerald-900/75 tabular-nums">
              <span className="truncate">
                {formatNumber(totalProdTons, 0)} t trituradas · {data.productionLogs.length} partes
              </span>
              <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-800 shrink-0">
                {openPanels.produccion ? (
                  <>
                    <span>Ocultar</span>
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <span>Abrir</span>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                )}
              </span>
            </div>
          </div>

          {/* Card 3: Disponibilidad de Flota — Pastel Violet */}
          <div
            role="button"
            tabIndex={0}
            aria-expanded={openPanels.flota}
            onClick={() => togglePanel('flota')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                togglePanel('flota');
              }
            }}
            className={`rounded-lg p-5 border transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
              openPanels.flota
                ? 'bg-violet-100/90 border-violet-400 ring-2 ring-violet-300/70 shadow-sm'
                : 'bg-violet-50 border-violet-200 hover:bg-violet-100/70 hover:border-violet-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-violet-900/80">
              <span>Disponibilidad de Flota</span>
              <Truck className="h-4 w-4 text-violet-600" aria-hidden="true" />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {operationalUnits} / {data.fleetUnits.length} activas
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-violet-900/75 tabular-nums">
              <span className="truncate">
                Gasto flota: {formatCurrency(totalFuelExpenses + totalMaintExpenses, 0)}
              </span>
              <span className="inline-flex items-center gap-0.5 font-semibold text-violet-800 shrink-0">
                {openPanels.flota ? (
                  <>
                    <span>Ocultar</span>
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <span>Abrir</span>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                )}
              </span>
            </div>
          </div>

          {/* Card 4: Alertas Plazos y Stock — Pastel Amber */}
          <div
            role="button"
            tabIndex={0}
            aria-expanded={openPanels.alertas}
            onClick={() => togglePanel('alertas')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                togglePanel('alertas');
              }
            }}
            className={`rounded-lg p-5 border transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
              openPanels.alertas
                ? 'bg-amber-100/90 border-amber-400 ring-2 ring-amber-300/70 shadow-sm'
                : 'bg-amber-50 border-amber-200 hover:bg-amber-100/70 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-amber-900/85">
              <span>Alertas Plazos y Stock</span>
              <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 font-mono tabular-nums">
              {urgentDeadlines.length + lowStockpiles.length} avisos
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-amber-900/80 tabular-nums">
              <span className="truncate">
                {urgentDeadlines.length} ITV/seguros · {lowStockpiles.length} bajo mínimo
              </span>
              <span className="inline-flex items-center gap-0.5 font-semibold text-amber-800 shrink-0">
                {openPanels.alertas ? (
                  <>
                    <span>Ocultar</span>
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <span>Abrir</span>
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </>
                )}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Expandable Sections Below KPI Cards (All Hidden by Default, Multi-Open Supported) */}
      <AnimatePresence initial={false}>
        {/* Section for Card 1: Existencias en Acopios */}
        {isStockpilesVisible && (
          <motion.section
            key="panel-acopios"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="bg-white border border-sky-200 rounded-lg overflow-hidden shadow-xs"
          >
            <div
              role="button"
              tabIndex={0}
              onClick={() => togglePanel('acopios')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  togglePanel('acopios');
                }
              }}
              className="bg-slate-900 hover:bg-slate-800/95 border-l-4 border-sky-400 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 text-white cursor-pointer select-none transition-colors"
            >
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Layers className="h-5 w-5 text-sky-400" aria-hidden="true" />
                  <span>Resumen de Acopios y Márgenes</span>
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Estado volumétrico y económico por granulometría
                </p>
              </div>
              <div
                className="flex items-center gap-2.5 shrink-0"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => onNavigate('inventario')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 px-3 py-1.5 rounded-md shadow-xs whitespace-nowrap transition-colors"
                >
                  <span>Ir a inventario</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => togglePanel('acopios')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-300 hover:text-white pl-2 border-l border-slate-700"
                >
                  <span>Minimizar</span>
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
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
                      <tr
                        key={sp.id}
                        className="odd:bg-white even:bg-sky-50/40 hover:bg-sky-50 transition-colors"
                      >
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
          </motion.section>
        )}

        {/* Section for Card 2: Coste Medio Producción */}
        {isProdVisible && (
          <motion.section
            key="panel-produccion"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="bg-white border border-emerald-200 rounded-lg overflow-hidden shadow-xs"
          >
            <div
              role="button"
              tabIndex={0}
              onClick={() => togglePanel('produccion')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  togglePanel('produccion');
                }
              }}
              className="bg-slate-900 hover:bg-slate-800/95 border-l-4 border-emerald-400 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 text-white cursor-pointer select-none transition-colors"
            >
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Factory className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                  <span>Resumen de Producción y Costes</span>
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Últimos partes diarios de trituración, tonelaje obtenido y coste unitario por lote
                </p>
              </div>
              <div
                className="flex items-center gap-2.5 shrink-0"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => onNavigate('maquinaria')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 px-3 py-1.5 rounded-md shadow-xs whitespace-nowrap transition-colors"
                >
                  <span>Ir a maquinaria</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => togglePanel('produccion')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300 hover:text-white pl-2 border-l border-slate-700"
                >
                  <span>Minimizar</span>
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Fecha · Lote</th>
                    <th className="py-2.5 px-4">Máquina / Destino</th>
                    <th className="py-2.5 px-4 text-right">Horas</th>
                    <th className="py-2.5 px-4 text-right">Producción</th>
                    <th className="py-2.5 px-4 text-right">Coste Total</th>
                    <th className="py-2.5 px-4 text-right">Coste / t</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {data.productionLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                        No hay partes de producción registrados.
                      </td>
                    </tr>
                  ) : (
                    data.productionLogs.slice(0, 8).map((log) => {
                      const cost = calcProductionTotalCost(log);
                      const unitCost = log.tons_produced > 0 ? cost / log.tons_produced : 0;
                      const sp = data.stockpiles.find((s) => s.id === log.stockpile_id);
                      return (
                        <tr
                          key={log.id}
                          className="odd:bg-white even:bg-emerald-50/40 hover:bg-emerald-50 transition-colors"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              {log.batch_code}
                            </div>
                            <div className="text-xs text-slate-500">
                              {formatDateEs(log.production_date)} · {log.shift}
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">{log.primary_machine}</div>
                            <div className="text-xs text-slate-500">
                              {sp ? `${sp.code} · ${sp.material_name}` : `Acopio #${log.stockpile_id}`}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                            {formatNumber(log.operating_hours, 1)} h
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatNumber(log.tons_produced, 0)} t
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                            {formatCurrency(cost, 2)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {formatCurrency(unitCost, 2)} / t
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </motion.section>
        )}

        {/* Section for Card 3: Disponibilidad de Flota */}
        {isFleetVisible && (
          <motion.section
            key="panel-flota"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="space-y-6"
          >
            {showFleetWorkshop && (
              <div className="bg-white border border-violet-200 rounded-lg overflow-hidden shadow-xs">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => togglePanel('flota')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      togglePanel('flota');
                    }
                  }}
                  className="bg-slate-900 hover:bg-slate-800/95 border-l-4 border-violet-400 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 text-white cursor-pointer select-none transition-colors"
                >
                  <div>
                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                      <Wrench className="h-5 w-5 text-violet-400" aria-hidden="true" />
                      <span>Flota en Taller o Avería</span>
                    </h2>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Unidades con intervención activa o incidencia reportada ({operationalUnits} de {data.fleetUnits.length} operativas)
                    </p>
                  </div>
                  <div
                    className="flex items-center gap-2.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate('flota', 'unidades')}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 px-3 py-1.5 rounded-md shadow-xs whitespace-nowrap transition-colors"
                    >
                      <span>Toda la flota</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePanel('flota')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-violet-300 hover:text-white pl-2 border-l border-slate-700"
                    >
                      <span>Minimizar</span>
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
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
                        className="w-full text-left px-5 py-3.5 hover:bg-violet-50/40 transition-colors flex items-start justify-between gap-3"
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
            )}

            {/* MariaDB Host Deployment Card */}
            {showSqlCard && (
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
                <div className="bg-slate-900 border-l-4 border-violet-400 border-b border-slate-800 px-5 py-3.5 text-white">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Database className="h-4 w-4 text-violet-400" aria-hidden="true" />
                    <span>Despliegue en Servidor MariaDB</span>
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Conexión SQL para persistencia de datos en cantera y hosting local
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {data.storageEngine === 'mariadb'
                      ? 'Conectado a su instancia MariaDB mediante variables de entorno del servidor.'
                      : 'Modo vista previa activo. Para conectar a su servidor MariaDB alojado, importe el esquema SQL y defina MARIADB_HOST, MARIADB_PORT, MARIADB_USER, MARIADB_PASSWORD y MARIADB_DATABASE en su host.'}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <a
                      href="/api/erp/schema"
                      download="schema_mariadb.sql"
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 shadow-xs transition-colors whitespace-nowrap"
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
            )}
          </motion.section>
        )}

        {/* Section for Card 4: Alertas Plazos y Stock */}
        {isAlertsVisible && (
          <motion.section
            key="panel-alertas"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="bg-white border border-amber-200 rounded-lg overflow-hidden shadow-xs"
          >
            <div
              role="button"
              tabIndex={0}
              onClick={() => togglePanel('alertas')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  togglePanel('alertas');
                }
              }}
              className="bg-slate-900 hover:bg-slate-800/95 border-l-4 border-amber-500 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 text-white cursor-pointer select-none transition-colors"
            >
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-amber-400" aria-hidden="true" />
                  <span>Avisos de Vencimientos y Stock Mínimo</span>
                </h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  ITV, seguros, tarjetas y acopios que requieren atención antes de fecha límite
                </p>
              </div>
              <div
                className="flex items-center gap-2.5 shrink-0"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => onNavigate('flota', 'mantenimiento')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 px-3 py-1.5 rounded-md shadow-xs whitespace-nowrap transition-colors"
                >
                  <span>Ver plazos</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => togglePanel('alertas')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-300 hover:text-white pl-2 border-l border-slate-700"
                >
                  <span>Minimizar</span>
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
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
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 hover:bg-amber-50/40 transition-colors"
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
                        className="px-3 py-1.5 text-xs font-medium text-white bg-slate-800 hover:bg-slate-700 rounded-md shadow-xs whitespace-nowrap transition-colors"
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
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 hover:bg-amber-50/40 transition-colors"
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
                    className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md shadow-xs whitespace-nowrap shrink-0 transition-colors"
                  >
                    Gestionar acopio
                  </button>
                </div>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
