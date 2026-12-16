'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Layers,
  Map as MapIcon,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { StockpileZoneMapBoard } from './StockpileZoneMapBoard';
import { StockpileZonesRowMatrix } from './ZoneStripMatrix';
import type { ErpSnapshot, ModulePermissions, MovementType } from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { formatCurrency, formatDateEs, formatNumber } from '@/lib/format';
import { canViewSection } from '@/lib/permissions';
import { downloadErpPdfReport } from '@/lib/pdf-reports';
import { CollapsibleSection } from './CollapsibleSection';
import { MultiSelectFilter } from './MultiSelectFilter';
import { PdfExportButton } from './PdfExportButton';

export function InventoryView({
  data,
  onRefresh,
  permissions = { read: true, create: true, modify: true },
  initialSubTab = 'acopios',
  initialMapZone,
}: {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  permissions?: ModulePermissions;
  initialSubTab?: 'acopios' | 'plano';
  initialMapZone?: string;
}) {
  const [activeSubTab, setActiveSubTab] = useState<'acopios' | 'plano'>(initialSubTab);
  const [selectedMapZone, setSelectedMapZone] = useState<string | undefined>(initialMapZone);
  const [search, setSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState<string[]>([]);
  const [granulometryFilter, setGranulometryFilter] = useState<string[]>([]);
  const [stockAlertFilter, setStockAlertFilter] = useState<string[]>([]);

  const [movementTypesFilter, setMovementTypesFilter] = useState<string[]>([]);
  const [movementStockpileFilter, setMovementStockpileFilter] = useState<string[]>([]);
  const [mvDateFrom, setMvDateFrom] = useState('');
  const [mvDateTo, setMvDateTo] = useState('');
  const [mvSearch, setMvSearch] = useState('');

  const [chartMetric, setChartMetric] = useState<'m3' | 'tons'>('m3');
  const [showNewMovement, setShowNewMovement] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Movement form state (defaults to volume in m³; tons computed from stockpile density)
  const [mvForm, setMvForm] = useState({
    stockpile_id: String(data.stockpiles[0]?.id ?? ''),
    movement_type: 'salida' as MovementType,
    volume_m3: '',
    reference_doc: '',
    destination_or_source: '',
    movement_date: '2026-12-15',
    notes: '',
  });

  const stockpileZoneOptions = useMemo(() => {
    const zones = Array.from(
      new Set(data.stockpiles.map((s) => s.zone_location).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, 'es'));
    return zones.map((z) => ({ value: z, label: z }));
  }, [data.stockpiles]);

  const granulometryOptions = useMemo(() => {
    const grans = Array.from(
      new Set(data.stockpiles.map((s) => s.granulometry).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b, 'es'));
    return grans.map((g) => ({ value: g, label: g }));
  }, [data.stockpiles]);

  const stockpileOptions = useMemo(
    () =>
      data.stockpiles.map((s) => ({
        value: String(s.id),
        label: `${s.code} · ${s.material_name}`,
        sublabel: s.zone_location,
      })),
    [data.stockpiles],
  );

  const filteredStockpiles = data.stockpiles.filter((sp) => {
    if (zoneFilter.length > 0 && !zoneFilter.includes(sp.zone_location)) return false;
    if (granulometryFilter.length > 0 && !granulometryFilter.includes(sp.granulometry)) {
      return false;
    }
    if (stockAlertFilter.length > 0) {
      const state = sp.current_tons <= sp.min_alert_tons ? 'bajo' : 'nominal';
      if (!stockAlertFilter.includes(state)) return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      sp.code.toLowerCase().includes(q) ||
      sp.material_name.toLowerCase().includes(q) ||
      sp.zone_location.toLowerCase().includes(q) ||
      sp.granulometry.toLowerCase().includes(q)
    );
  });

  const filteredMovements = data.stockMovements.filter((mv) => {
    if (movementTypesFilter.length > 0 && !movementTypesFilter.includes(mv.movement_type)) {
      return false;
    }
    if (
      movementStockpileFilter.length > 0 &&
      !movementStockpileFilter.includes(String(mv.stockpile_id))
    ) {
      return false;
    }
    if (mvDateFrom && mv.movement_date < mvDateFrom) return false;
    if (mvDateTo && mv.movement_date > mvDateTo) return false;
    const q = mvSearch.trim().toLowerCase();
    if (q) {
      const sp = data.stockpiles.find((s) => s.id === mv.stockpile_id);
      const matches =
        mv.reference_doc.toLowerCase().includes(q) ||
        mv.destination_or_source.toLowerCase().includes(q) ||
        mv.notes.toLowerCase().includes(q) ||
        (sp?.code.toLowerCase().includes(q) ?? false) ||
        (sp?.material_name.toLowerCase().includes(q) ?? false);
      if (!matches) return false;
    }
    return true;
  });

  const [mvSortField, setMvSortField] = useState<'movement_date' | 'movement_type' | 'reference_doc'>('movement_date');
  const [mvSortDir, setMvSortDir] = useState<'asc' | 'desc'>('desc');

  function handleMvSort(field: typeof mvSortField) {
    if (mvSortField === field) {
      setMvSortDir(mvSortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setMvSortField(field);
      setMvSortDir('desc');
    }
  }

  const sortedMovements = [...filteredMovements].sort((a, b) => {
    let valA: any = a[mvSortField];
    let valB: any = b[mvSortField];
    if (typeof valA === 'string') {
      valA = valA.toLowerCase();
      valB = (valB as string).toLowerCase();
    }
    if (valA < valB) return mvSortDir === 'asc' ? -1 : 1;
    if (valA > valB) return mvSortDir === 'asc' ? 1 : -1;
    return 0;
  });

  const selectedMvStockpile =
    data.stockpiles.find((s) => String(s.id) === mvForm.stockpile_id) ?? data.stockpiles[0];
  const mvDensity =
    selectedMvStockpile && selectedMvStockpile.density_t_m3 > 0
      ? selectedMvStockpile.density_t_m3
      : 1.6;
  const mvM3Num = Number(mvForm.volume_m3);
  const computedMvTons =
    Number.isFinite(mvM3Num) && mvM3Num > 0
      ? Math.round(mvM3Num * mvDensity * 100) / 100
      : 0;

  async function handleCreateMovement(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/movements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stockpile_id: mvForm.stockpile_id,
          movement_type: mvForm.movement_type,
          volume_m3: mvForm.volume_m3,
          tons: computedMvTons,
          reference_doc: mvForm.reference_doc,
          destination_or_source: mvForm.destination_or_source,
          movement_date: mvForm.movement_date,
          notes: mvForm.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al registrar movimiento');
      setShowNewMovement(false);
      setMvForm({
        stockpile_id: String(data.stockpiles[0]?.id ?? ''),
        movement_type: 'salida',
        volume_m3: '',
        reference_doc: '',
        destination_or_source: '',
        movement_date: '2026-12-15',
        notes: '',
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  const totalFilteredTons = filteredStockpiles.reduce((acc, s) => acc + s.current_tons, 0);
  const totalFilteredM3 = filteredStockpiles.reduce((acc, s) => {
    const d = s.density_t_m3 > 0 ? s.density_t_m3 : 1.6;
    const m3 = Number.isFinite(s.current_m3) && s.current_m3 >= 0 ? s.current_m3 : s.current_tons / d;
    return acc + m3;
  }, 0);
  const totalFilteredValue = filteredStockpiles.reduce(
    (acc, s) => acc + s.current_tons * s.unit_price_eur,
    0,
  );

  async function handleDownloadStockpilesPdf() {
    const alertLabels = stockAlertFilter
      .map((s) => (s === 'bajo' ? 'Bajo mínimo' : 'Nominal'))
      .join(', ');

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Listado de Acopios y Existencias de Áridos',
      subtitle: 'Volumen geométrico, tonelaje calculado, densidad, capacidad y valoración económica',
      fileName: 'informe_acopios_existencias',
      orientation: 'landscape',
      filters: [
        { label: 'Zonas de Acopio', value: zoneFilter.join(', ') },
        { label: 'Granulometrías', value: granulometryFilter.join(', ') },
        { label: 'Estado', value: alertLabels },
        { label: 'Búsqueda', value: search.trim() },
      ],
      stats: [
        { label: 'Acopios Listados', value: String(filteredStockpiles.length) },
        { label: 'Volumen Total', value: `${formatNumber(totalFilteredM3, 0)} m³` },
        { label: 'Peso Total Calc.', value: `${formatNumber(totalFilteredTons, 0)} t` },
        { label: 'Valoración PVP', value: formatCurrency(totalFilteredValue, 0) },
      ],
      columns: [
        { header: 'Código', width: 20 },
        { header: 'Material' },
        { header: 'Granulom.', width: 22 },
        { header: 'Zona de Acopio' },
        { header: 'Volumen', align: 'right', width: 24 },
        { header: 'Toneladas', align: 'right', width: 24 },
        { header: 'Dens.', align: 'right', width: 16 },
        { header: 'Ocup.', align: 'right', width: 16 },
        { header: 'Coste / PVP', align: 'right', width: 28 },
        { header: 'Estado', width: 22 },
      ],
      rows: filteredStockpiles.map((sp) => {
        const density = sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
        const volumeM3 =
          Number.isFinite(sp.current_m3) && sp.current_m3 >= 0
            ? sp.current_m3
            : sp.current_tons / density;
        const pct = Math.min(
          100,
          Math.round((sp.current_tons / Math.max(1, sp.max_capacity_tons)) * 100),
        );
        const isLow = sp.current_tons <= sp.min_alert_tons;
        return [
          sp.code,
          sp.material_name,
          sp.granulometry,
          sp.zone_location,
          `${formatNumber(volumeM3, 0)} m³`,
          `${formatNumber(sp.current_tons, 0)} t`,
          formatNumber(density, 2),
          `${pct}%`,
          `${formatCurrency(sp.unit_cost_eur, 2)} / ${formatCurrency(sp.unit_price_eur, 2)}`,
          isLow ? 'Bajo mínimo' : 'Nominal',
        ];
      }),
      totalsRow: [
        `TOTAL (${filteredStockpiles.length})`,
        '',
        '',
        '',
        `${formatNumber(totalFilteredM3, 0)} m³`,
        `${formatNumber(totalFilteredTons, 0)} t`,
        '',
        '',
        formatCurrency(totalFilteredValue, 0),
        '',
      ],
    });
  }

  async function handleDownloadMovementsPdf() {
    const typeLabels = movementTypesFilter
      .map((t) => (t === 'entrada' ? 'Entradas' : t === 'salida' ? 'Salidas' : 'Ajustes'))
      .join(', ');
    const spLabels = movementStockpileFilter
      .map((id) => {
        const sp = data.stockpiles.find((s) => String(s.id) === id);
        return sp ? `${sp.code} (${sp.material_name})` : id;
      })
      .join(', ');

    let inTons = 0;
    let outTons = 0;
    let totalM3Abs = 0;
    for (const mv of sortedMovements) {
      const sp = data.stockpiles.find((s) => s.id === mv.stockpile_id);
      const dens = sp && sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
      totalM3Abs += mv.tons / dens;
      if (mv.movement_type === 'entrada') inTons += mv.tons;
      if (mv.movement_type === 'salida') outTons += mv.tons;
    }

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Histórico de Movimientos de Acopios',
      subtitle: 'Trazabilidad de entradas, salidas por albarán y ajustes topográficos',
      fileName: 'informe_movimientos_acopios',
      orientation: 'landscape',
      filters: [
        { label: 'Tipo Movimiento', value: typeLabels },
        { label: 'Acopios', value: spLabels },
        {
          label: 'Periodo',
          value:
            mvDateFrom || mvDateTo
              ? `${mvDateFrom ? formatDateEs(mvDateFrom) : 'Inicio'} a ${mvDateTo ? formatDateEs(mvDateTo) : 'Actualidad'}`
              : '',
        },
        { label: 'Búsqueda', value: mvSearch.trim() },
      ],
      stats: [
        { label: 'Movimientos', value: String(sortedMovements.length) },
        { label: 'Entradas', value: `+${formatNumber(inTons, 1)} t` },
        { label: 'Salidas', value: `-${formatNumber(outTons, 1)} t` },
        { label: 'Balance Neto', value: `${formatNumber(inTons - outTons, 1)} t` },
      ],
      columns: [
        { header: 'Fecha', width: 22 },
        { header: 'Tipo', width: 20 },
        { header: 'Acopio' },
        { header: 'Documento', width: 32 },
        { header: 'Origen / Destino' },
        { header: 'Volumen (m³)', align: 'right', width: 24 },
        { header: 'Toneladas (t)', align: 'right', width: 24 },
      ],
      rows: sortedMovements.map((mv) => {
        const sp = data.stockpiles.find((s) => s.id === mv.stockpile_id);
        const dens = sp && sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
        const mvM3 = mv.tons / dens;
        const sign = mv.movement_type === 'salida' ? '-' : '+';
        const typeLabel =
          mv.movement_type === 'entrada'
            ? 'Entrada'
            : mv.movement_type === 'salida'
              ? 'Salida'
              : 'Ajuste';
        return [
          formatDateEs(mv.movement_date),
          typeLabel,
          sp ? `${sp.code} · ${sp.material_name}` : `Acopio #${mv.stockpile_id}`,
          mv.reference_doc,
          mv.notes ? `${mv.destination_or_source} (${mv.notes})` : mv.destination_or_source,
          `${sign}${formatNumber(mvM3, 1)} m³`,
          `${sign}${formatNumber(mv.tons, 1)} t`,
        ];
      }),
      totalsRow: [
        `TOTAL (${sortedMovements.length})`,
        '',
        '',
        '',
        `Entradas: +${formatNumber(inTons, 1)} t · Salidas: -${formatNumber(outTons, 1)} t`,
        `${formatNumber(totalM3Abs, 1)} m³`,
        `${formatNumber(inTons - outTons, 1)} t`,
      ],
    });
  }

  const totalStockpileZoneMaps =
    data.settings?.inventory?.stockpile_zones?.length ??
    data.settings?.inventory?.stockpile_zone_maps?.length ??
    0;

  const showStockpileMatrix = canViewSection(permissions, 'zonas_acopio_matriz');
  const showPlanoAcopios = canViewSection(permissions, 'plano_acopios');
  const showChart = canViewSection(permissions, 'grafica_existencias');
  const showCards = canViewSection(permissions, 'fichas_acopios');
  const showMovements = canViewSection(permissions, 'registro_movimientos');

  const hasAcopiosTabContent =
    showStockpileMatrix || showChart || showCards || showMovements;
  const hasAnyVisibleSection = hasAcopiosTabContent || showPlanoAcopios;

  const effectiveSubTab: 'acopios' | 'plano' =
    activeSubTab === 'plano' && showPlanoAcopios
      ? 'plano'
      : hasAcopiosTabContent
        ? 'acopios'
        : 'plano';

  return (
    <div className="space-y-6">
      {!hasAnyVisibleSection && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          No hay secciones visibles habilitadas para tu perfil en Acopios e Inventario.
        </div>
      )}

      {/* Primera sección: Matriz de 1 fila con fotos de zonas de acopio y sus acopios */}
      {effectiveSubTab === 'acopios' && showStockpileMatrix && (
        <StockpileZonesRowMatrix
          data={data}
          onOpenStockpileMap={
            showPlanoAcopios
              ? (zoneName) => {
                  setSelectedMapZone(zoneName);
                  setActiveSubTab('plano');
                }
              : undefined
          }
        />
      )}

      {/* Sub-tab Switcher: Acopios vs Plano de Zonas de Acopio */}
      {hasAnyVisibleSection && (
      <div className="bg-slate-900 border-l-4 border-amber-500 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Gestión de Inventario y Plano Visual de Zonas de Acopio
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Consulte existencias, movimientos y visualice todas las zonas de acopio con zoom y pantalla completa
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 bg-slate-800 p-1 rounded-md border border-slate-700 self-start sm:self-auto">
          {hasAcopiosTabContent && (
            <button
              type="button"
              onClick={() => setActiveSubTab('acopios')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                effectiveSubTab === 'acopios'
                  ? 'bg-amber-400 text-slate-950 font-bold shadow-xs'
                  : 'text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Acopios y Movimientos</span>
            </button>
          )}
          {showPlanoAcopios && (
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
              <span>Plano de Zonas de Acopio</span>
              {totalStockpileZoneMaps > 0 && (
                <span
                  className={`ml-0.5 px-1.5 py-0 rounded font-mono text-[10px] ${
                    effectiveSubTab === 'plano'
                      ? 'bg-slate-950/15 text-slate-950'
                      : 'bg-slate-700 text-amber-300'
                  }`}
                >
                  {totalStockpileZoneMaps}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
      )}

      {!hasAnyVisibleSection ? null : effectiveSubTab === 'plano' ? (
        <StockpileZoneMapBoard
          data={data}
          onRefresh={onRefresh}
          canEditZones={false}
          initialZoneName={selectedMapZone}
        />
      ) : (
        <>
          {/* Vertical Column Bar Chart for All Stockpiles */}
          {showChart && (
            <CollapsibleSection
              title="Gráfica de Existencias por Acopio (Barras Verticales)"
              subtitle={`Comparativa de todos los acopios (${data.stockpiles.length}) con columnas verticales y código de color individual`}
              icon={<BarChart3 className="h-5 w-5 text-amber-400" aria-hidden="true" />}
              headerActions={
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-300 font-medium hidden sm:inline">Ver por:</span>
                  <div className="inline-flex items-center p-1 bg-slate-950/80 border border-slate-800 rounded-md">
                    <button
                      type="button"
                      onClick={() => setChartMetric('m3')}
                      className={`px-3 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap ${
                        chartMetric === 'm3'
                          ? 'bg-amber-500 text-slate-950 shadow-xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Volumen (m³)
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartMetric('tons')}
                      className={`px-3 py-1 text-xs font-bold rounded transition-colors whitespace-nowrap ${
                        chartMetric === 'tons'
                          ? 'bg-amber-500 text-slate-950 shadow-xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Toneladas (t)
                    </button>
                  </div>
                </div>
              }
              defaultOpen={false}
              contentClassName="p-5 space-y-5"
            >
          {/* Global Summary Badge */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-slate-50 border border-slate-200 rounded-md text-xs">
          <div className="flex items-center gap-4 text-slate-600">
            <span>
              Total Acopios: <strong className="text-slate-900 font-mono">{data.stockpiles.length}</strong>
            </span>
            <span>
              Volumen Total: <strong className="text-slate-900 font-mono">{formatNumber(data.stockpiles.reduce((a, s) => a + (s.current_m3 > 0 ? s.current_m3 : s.current_tons / (s.density_t_m3 || 1.6)), 0), 0)} m³</strong>
            </span>
            <span>
              Tonelaje Total: <strong className="text-slate-900 font-mono">{formatNumber(data.stockpiles.reduce((a, s) => a + s.current_tons, 0), 0)} t</strong>
            </span>
          </div>
          <div className="text-slate-500 text-[11px]">
            * Columnas en escala relativa al valor máximo actual
          </div>
        </div>

        {/* Vertical Chart Plot Area */}
        {(() => {
          const allSp = data.stockpiles;
          const maxRaw = Math.max(
            ...allSp.map((s) => {
              const d = s.density_t_m3 > 0 ? s.density_t_m3 : 1.6;
              const m3 = Number.isFinite(s.current_m3) && s.current_m3 >= 0 ? s.current_m3 : s.current_tons / d;
              return chartMetric === 'm3' ? m3 : s.current_tons;
            }),
            100,
          );
          const yMax = Math.ceil((maxRaw * 1.2) / 1000) * 1000;
          const yTicks = [yMax, Math.round(yMax * 0.75), Math.round(yMax * 0.5), Math.round(yMax * 0.25), 0];

          const STOCKPILE_PALETTE = [
            {
              from: 'from-amber-600',
              to: 'to-amber-400',
              border: 'border-amber-500',
              text: 'text-amber-700',
              badge: 'bg-amber-100 text-amber-800 border-amber-300',
              dot: 'bg-amber-500',
            },
            {
              from: 'from-emerald-600',
              to: 'to-emerald-400',
              border: 'border-emerald-500',
              text: 'text-emerald-700',
              badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
              dot: 'bg-emerald-500',
            },
            {
              from: 'from-sky-600',
              to: 'to-sky-400',
              border: 'border-sky-500',
              text: 'text-sky-700',
              badge: 'bg-sky-100 text-sky-800 border-sky-300',
              dot: 'bg-sky-500',
            },
            {
              from: 'from-violet-600',
              to: 'to-violet-400',
              border: 'border-violet-500',
              text: 'text-violet-700',
              badge: 'bg-violet-100 text-violet-800 border-violet-300',
              dot: 'bg-violet-500',
            },
            {
              from: 'from-rose-600',
              to: 'to-rose-400',
              border: 'border-rose-500',
              text: 'text-rose-700',
              badge: 'bg-rose-100 text-rose-800 border-rose-300',
              dot: 'bg-rose-500',
            },
            {
              from: 'from-teal-600',
              to: 'to-teal-400',
              border: 'border-teal-500',
              text: 'text-teal-700',
              badge: 'bg-teal-100 text-teal-800 border-teal-300',
              dot: 'bg-teal-500',
            },
            {
              from: 'from-indigo-600',
              to: 'to-indigo-400',
              border: 'border-indigo-500',
              text: 'text-indigo-700',
              badge: 'bg-indigo-100 text-indigo-800 border-indigo-300',
              dot: 'bg-indigo-500',
            },
            {
              from: 'from-orange-600',
              to: 'to-orange-400',
              border: 'border-orange-500',
              text: 'text-orange-700',
              badge: 'bg-orange-100 text-orange-800 border-orange-300',
              dot: 'bg-orange-500',
            },
            {
              from: 'from-cyan-600',
              to: 'to-cyan-400',
              border: 'border-cyan-500',
              text: 'text-cyan-700',
              badge: 'bg-cyan-100 text-cyan-800 border-cyan-300',
              dot: 'bg-cyan-500',
            },
            {
              from: 'from-fuchsia-600',
              to: 'to-fuchsia-400',
              border: 'border-fuchsia-500',
              text: 'text-fuchsia-700',
              badge: 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-300',
              dot: 'bg-fuchsia-500',
            },
            {
              from: 'from-lime-600',
              to: 'to-lime-400',
              border: 'border-lime-500',
              text: 'text-lime-700',
              badge: 'bg-lime-100 text-lime-800 border-lime-300',
              dot: 'bg-lime-500',
            },
            {
              from: 'from-slate-700',
              to: 'to-slate-500',
              border: 'border-slate-600',
              text: 'text-slate-700',
              badge: 'bg-slate-100 text-slate-800 border-slate-300',
              dot: 'bg-slate-600',
            },
          ];

          return (
            <div className="relative pt-4">
              {/* Outer horizontal scroll container for responsive support */}
              <div className="overflow-x-auto pb-4">
                <div className="relative min-w-[700px] h-80 flex">
                  {/* Left Y-Axis Markings */}
                  <div className="w-16 shrink-0 h-64 flex flex-col justify-between items-end pr-3 font-mono text-[11px] text-slate-400 select-none">
                    {yTicks.map((val, i) => (
                      <span key={i} className="tabular-nums leading-none">
                        {val >= 1000 ? `${formatNumber(val / 1000, 1)}k` : val} {chartMetric === 'm3' ? 'm³' : 't'}
                      </span>
                    ))}
                  </div>

                  {/* Main Chart Graphic with Horizontal Gridlines */}
                  <div className="relative flex-1 h-64 flex items-end">
                    {/* Background Grid Lines */}
                    <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                      <div className="border-b border-dashed border-slate-200 w-full" />
                      <div className="border-b border-dashed border-slate-200 w-full" />
                      <div className="border-b border-dashed border-slate-200 w-full" />
                      <div className="border-b border-dashed border-slate-200 w-full" />
                      <div className="border-b-2 border-slate-300 w-full" />
                    </div>

                    {/* Columns Row */}
                    <div className="relative w-full h-full flex items-end justify-around px-2 z-10">
                      {allSp.map((sp, idx) => {
                        const density = sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
                        const volumeM3 = Number.isFinite(sp.current_m3) && sp.current_m3 >= 0 ? sp.current_m3 : Math.round((sp.current_tons / density) * 100) / 100;
                        const currentVal = chartMetric === 'm3' ? volumeM3 : sp.current_tons;
                        const heightPct = Math.min(100, Math.max(5, (currentVal / yMax) * 100));
                        const palette = STOCKPILE_PALETTE[idx % STOCKPILE_PALETTE.length];
                        const isLow = sp.current_tons <= sp.min_alert_tons;

                        return (
                          <div
                            key={sp.id}
                            className="flex flex-col items-center justify-end h-full flex-1 max-w-[110px] min-w-[65px] px-1 group"
                          >
                            {/* Values on top of column */}
                            <div className="flex flex-col items-center mb-1 text-center select-none transition-transform group-hover:-translate-y-0.5">
                              {isLow && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-red-700 bg-red-100 border border-red-300 px-1 py-0.2 rounded-full mb-0.5 shadow-xs">
                                  <AlertTriangle className="h-2.5 w-2.5" />
                                  <span>Bajo</span>
                                </span>
                              )}
                              <span className="font-mono text-xs font-bold text-slate-900 tabular-nums leading-tight">
                                {chartMetric === 'm3' ? `${formatNumber(volumeM3, 0)} m³` : `${formatNumber(sp.current_tons, 0)} t`}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500 tabular-nums leading-none">
                                {chartMetric === 'm3' ? `${formatNumber(sp.current_tons, 0)} t` : `${formatNumber(volumeM3, 0)} m³`}
                              </span>
                            </div>

                            {/* The Vertical Column Bar */}
                            <div
                              style={{ height: `${heightPct}%` }}
                              className={`w-10 sm:w-12 lg:w-14 rounded-t-lg bg-gradient-to-t ${palette.from} ${palette.to} border-t border-x ${palette.border} shadow-sm transition-all duration-300 relative group-hover:brightness-110 group-hover:shadow-md cursor-pointer ${
                                isLow ? 'ring-2 ring-red-500/80 ring-offset-1' : ''
                              }`}
                              title={`${sp.code} (${sp.material_name})\nVolumen: ${formatNumber(volumeM3, 0)} m³\nPeso: ${formatNumber(sp.current_tons, 0)} t\nDensidad: ${formatNumber(density, 2)} t/m³\nUbicación: ${sp.zone_location}`}
                            >
                              {/* Shiny glass highlight reflection effect */}
                              <div className="absolute top-0 inset-x-0 h-2 bg-white/30 rounded-t-lg pointer-events-none" />
                            </div>

                            {/* X-Axis Labels Below */}
                            <div className="pt-2 flex flex-col items-center text-center w-full">
                              <span className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded border ${palette.badge} whitespace-nowrap shadow-xs`}>
                                {sp.code}
                              </span>
                              <span
                                className="text-[11px] font-medium text-slate-800 line-clamp-1 mt-1 max-w-[95px]"
                                title={sp.material_name}
                              >
                                {sp.material_name}
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                {sp.granulometry}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Legend with All Stockpiles */}
              <div className="pt-3 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  Leyenda de Acopios Registrados:
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {allSp.map((sp, idx) => {
                    const palette = STOCKPILE_PALETTE[idx % STOCKPILE_PALETTE.length];
                    const density = sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
                    const volumeM3 = Number.isFinite(sp.current_m3) && sp.current_m3 >= 0 ? sp.current_m3 : Math.round((sp.current_tons / density) * 100) / 100;
                    return (
                      <div
                        key={sp.id}
                        className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-md text-xs"
                      >
                        <span className={`h-3.5 w-3.5 shrink-0 rounded-xs ${palette.dot}`} />
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-slate-900 truncate">
                            {sp.code}
                          </div>
                          <div className="text-[11px] text-slate-600 truncate" title={sp.material_name}>
                            {sp.material_name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 tabular-nums">
                            {formatNumber(volumeM3, 0)} m³ · {formatNumber(sp.current_tons, 0)} t
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}
        </CollapsibleSection>
      )}

      {/* Stockpiles Section Header & Grid */}
      {showCards && (
        <CollapsibleSection
          title="Fichas Individuales de Acopios y Precios"
          subtitle="Volumen geométrico en m³, peso calculado según densidad aparente y margen económico"
          icon={<Layers className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={`${filteredStockpiles.length} acopios · ${formatNumber(totalFilteredTons, 0)} t`}
          headerActions={
            <>
              <PdfExportButton
                onExport={handleDownloadStockpilesPdf}
                label="Descargar PDF"
                theme="dark"
              />
              {permissions.create && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowNewMovement(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 shadow-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Registrar Movimiento</span>
                </button>
              )}
            </>
          }
          defaultOpen={false}
          contentClassName="p-5 space-y-4 bg-slate-50/50 rounded-b-lg"
        >
          {/* Multi-Select Filter Bar for Stockpiles */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search
                  className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar acopio por código, árido, granulometría o zona..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                <span>
                  Volumen: <strong className="text-slate-900">{formatNumber(totalFilteredM3, 0)} m³</strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">|</span>
                <span>
                  Peso calc.: <strong className="text-slate-900">{formatNumber(totalFilteredTons, 0)} t</strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
              <MultiSelectFilter
                options={stockpileZoneOptions}
                selected={zoneFilter}
                onChange={setZoneFilter}
                allLabel="Todas las zonas de acopio"
                ariaLabel="Filtrar acopios por zonas"
                className="w-full sm:w-56"
              />
              <MultiSelectFilter
                options={granulometryOptions}
                selected={granulometryFilter}
                onChange={setGranulometryFilter}
                allLabel="Todas las granulometrías"
                ariaLabel="Filtrar acopios por granulometría"
                className="w-full sm:w-52"
              />
              <MultiSelectFilter
                options={[
                  { value: 'nominal', label: 'Nivel Nominal' },
                  { value: 'bajo', label: 'Bajo mínimo (Alerta)' },
                ]}
                selected={stockAlertFilter}
                onChange={setStockAlertFilter}
                allLabel="Todos los estados"
                ariaLabel="Filtrar acopios por estado"
                className="w-full sm:w-48"
              />
              {(zoneFilter.length > 0 ||
                granulometryFilter.length > 0 ||
                stockAlertFilter.length > 0 ||
                search.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setZoneFilter([]);
                    setGranulometryFilter([]);
                    setStockAlertFilter([]);
                    setSearch('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Limpiar filtros</span>
                </button>
              )}
            </div>
          </div>

          {/* Stockpiles Grid */}
          {filteredStockpiles.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
              No hay acopios que coincidan con la búsqueda.
            </div>
          ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredStockpiles.map((sp) => {
            const pct = Math.min(
              100,
              Math.round((sp.current_tons / Math.max(1, sp.max_capacity_tons)) * 100),
            );
            const isLow = sp.current_tons <= sp.min_alert_tons;
            const margin = sp.unit_price_eur - sp.unit_cost_eur;
            const density = sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
            const volumeM3 =
              Number.isFinite(sp.current_m3) && sp.current_m3 >= 0
                ? sp.current_m3
                : Math.round((sp.current_tons / density) * 100) / 100;
            return (
              <div
                key={sp.id}
                className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-700">
                      {sp.code} · {sp.granulometry}
                    </span>
                    {isLow ? (
                      <span className="inline-flex items-center gap-1 font-medium text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Bajo mínimo</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Nominal</span>
                      </span>
                    )}
                  </div>

                  <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                    {sp.material_name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">{sp.zone_location}</p>

                  {/* Capacity Bar + Volume & Density */}
                  <div className="mt-4">
                    <div className="flex items-baseline justify-between gap-2 text-xs mb-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                          {formatNumber(volumeM3, 0)} m³
                        </span>
                        <span className="font-mono text-xs font-medium text-amber-700 tabular-nums">
                          {formatNumber(sp.current_tons, 0)} t
                        </span>
                      </div>
                      <span className="text-slate-500 font-mono tabular-nums">
                        {pct}% de {formatNumber(sp.max_capacity_tons, 0)} t
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          isLow ? 'bg-red-600' : 'bg-slate-800'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 block">Densidad</span>
                    <span className="font-mono font-medium text-slate-800 tabular-nums">
                      {formatNumber(density, 2)} t/m³
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Mín. alerta</span>
                    <span className="font-mono font-medium text-slate-800 tabular-nums">
                      {formatNumber(sp.min_alert_tons, 0)} t
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Coste / PVP</span>
                    <span className="font-mono font-medium text-slate-800 tabular-nums">
                      {formatCurrency(sp.unit_cost_eur, 2)} / {formatCurrency(sp.unit_price_eur, 2)}
                    </span>
                  </div>
                  <div className="sm:text-right">
                    <span className="text-slate-500 block">Margen bruto</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      +{formatCurrency(margin, 2)}/t
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
          )}
        </CollapsibleSection>
      )}

      {/* Movements Table */}
      {showMovements && (
        <CollapsibleSection
          title="Registro de Entradas, Salidas y Ajustes"
          subtitle="Trazabilidad de pesajes en báscula y partes de planta"
          icon={<ArrowDownLeft className="h-5 w-5 text-amber-400" aria-hidden="true" />}
          badge={`${sortedMovements.length} registros`}
          headerActions={
            <>
              <PdfExportButton
                onExport={handleDownloadMovementsPdf}
                label="Descargar PDF"
                theme="dark"
              />
              {!showCards && permissions.create && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowNewMovement(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 shadow-xs transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Registrar Movimiento</span>
                </button>
              )}
            </>
          }
          defaultOpen={false}
        >

        {/* Multi-Select Filter Bar for Movements */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center gap-2.5">
          <div className="relative flex-1 min-w-[180px]">
            <Search
              className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={mvSearch}
              onChange={(e) => setMvSearch(e.target.value)}
              placeholder="Buscar documento, cliente, acopio..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 flex-[2]">
            <MultiSelectFilter
              options={[
                { value: 'entrada', label: 'Entradas' },
                { value: 'salida', label: 'Salidas' },
                { value: 'ajuste', label: 'Ajustes' },
              ]}
              selected={movementTypesFilter}
              onChange={setMovementTypesFilter}
              allLabel="Todos los tipos"
              ariaLabel="Filtrar movimientos por tipo"
            />
            <MultiSelectFilter
              options={stockpileOptions}
              selected={movementStockpileFilter}
              onChange={setMovementStockpileFilter}
              allLabel="Todos los acopios"
              ariaLabel="Filtrar movimientos por acopio"
            />
            <input
              type="date"
              value={mvDateFrom}
              onChange={(e) => setMvDateFrom(e.target.value)}
              aria-label="Movimientos desde fecha"
              className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-mono"
            />
            <input
              type="date"
              value={mvDateTo}
              onChange={(e) => setMvDateTo(e.target.value)}
              aria-label="Movimientos hasta fecha"
              className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md font-mono"
            />
          </div>
          {(movementTypesFilter.length > 0 ||
            movementStockpileFilter.length > 0 ||
            mvDateFrom ||
            mvDateTo ||
            mvSearch.trim()) && (
            <button
              type="button"
              onClick={() => {
                setMovementTypesFilter([]);
                setMovementStockpileFilter([]);
                setMvDateFrom('');
                setMvDateTo('');
                setMvSearch('');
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
                  onClick={() => handleMvSort('movement_date')}
                  className="py-2.5 px-4 cursor-pointer hover:bg-slate-100 transition-colors select-none"
                >
                  Fecha {mvSortField === 'movement_date' && (mvSortDir === 'asc' ? '▲' : '▼')}
                </th>
                <th
                  onClick={() => handleMvSort('movement_type')}
                  className="py-2.5 px-4 cursor-pointer hover:bg-slate-100 transition-colors select-none"
                >
                  Tipo {mvSortField === 'movement_type' && (mvSortDir === 'asc' ? '▲' : '▼')}
                </th>
                <th className="py-2.5 px-4">Acopio</th>
                <th
                  onClick={() => handleMvSort('reference_doc')}
                  className="py-2.5 px-4 cursor-pointer hover:bg-slate-100 transition-colors select-none"
                >
                  Documento {mvSortField === 'reference_doc' && (mvSortDir === 'asc' ? '▲' : '▼')}
                </th>
                <th className="py-2.5 px-4">Origen / Destino</th>
                <th className="py-2.5 px-4 text-right">Volumen / Tonelaje</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {sortedMovements.map((mv) => {
                const sp = data.stockpiles.find((s) => s.id === mv.stockpile_id);
                const spDens = sp && sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
                const mvM3 = mv.tons / spDens;
                const sign = mv.movement_type === 'salida' ? '-' : '+';
                return (
                  <tr key={mv.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      {formatDateEs(mv.movement_date)}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium">
                      {mv.movement_type === 'entrada' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Entrada</span>
                        </span>
                      ) : mv.movement_type === 'salida' ? (
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Salida</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-700">
                          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ajuste</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900 font-medium">
                      {sp ? `${sp.code} · ${sp.material_name}` : `Acopio #${mv.stockpile_id}`}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">
                      {mv.reference_doc}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      <div>{mv.destination_or_source}</div>
                      {mv.notes && <div className="text-slate-400">{mv.notes}</div>}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <div className="font-medium text-slate-900">
                        {sign}
                        {formatNumber(mvM3, 1)} m³
                      </div>
                      <div className="text-xs text-slate-500">
                        {sign}
                        {formatNumber(mv.tons, 1)} t
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>
      )}

      {/* Modal: New Movement */}
      {showNewMovement && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Registrar Movimiento de Acopio
              </h3>
              <button
                type="button"
                onClick={() => setShowNewMovement(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateMovement} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Acopio</label>
                  <select
                    value={mvForm.stockpile_id}
                    onChange={(e) => setMvForm({ ...mvForm, stockpile_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.stockpiles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.material_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tipo Movimiento
                  </label>
                  <select
                    value={mvForm.movement_type}
                    onChange={(e) =>
                      setMvForm({ ...mvForm, movement_type: e.target.value as MovementType })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="entrada">Entrada (Producción / Acopio)</option>
                    <option value="salida">Salida (Albarán / Expedición)</option>
                    <option value="ajuste">Ajuste topográfico (Nuevo total)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {mvForm.movement_type === 'ajuste' ? 'Volumen Final (m³)' : 'Volumen (m³)'}
                  </label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={mvForm.volume_m3}
                    onChange={(e) => setMvForm({ ...mvForm, volume_m3: e.target.value })}
                    placeholder="200"
                    className="w-full px-3 py-2 text-sm border border-amber-300 bg-white rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Toneladas ({formatNumber(mvDensity, 2)} t/m³)
                  </label>
                  <input
                    readOnly
                    tabIndex={-1}
                    value={`${formatNumber(computedMvTons, 2)} t`}
                    aria-label="Toneladas calculadas según densidad"
                    className="w-full px-3 py-2 text-sm border border-slate-200 bg-slate-50 text-slate-700 rounded-md font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
                  <input
                    required
                    type="date"
                    value={mvForm.movement_date}
                    onChange={(e) => setMvForm({ ...mvForm, movement_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nº Albarán / Parte
                  </label>
                  <input
                    required
                    value={mvForm.reference_doc}
                    onChange={(e) => setMvForm({ ...mvForm, reference_doc: e.target.value })}
                    placeholder="ALB-2026-8850"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cliente / Planta Origen
                  </label>
                  <input
                    required
                    value={mvForm.destination_or_source}
                    onChange={(e) =>
                      setMvForm({ ...mvForm, destination_or_source: e.target.value })
                    }
                    placeholder="Hormigones del Duero S.L."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observaciones
                </label>
                <input
                  value={mvForm.notes}
                  onChange={(e) => setMvForm({ ...mvForm, notes: e.target.value })}
                  placeholder="Pesaje báscula 1"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewMovement(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Registrando...' : 'Confirmar Movimiento'}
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
