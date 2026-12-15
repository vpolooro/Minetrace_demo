'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Layers,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { ErpSnapshot, MovementType } from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { formatCurrency, formatDateEs, formatNumber } from '@/lib/format';

export function InventoryView({
  data,
  onRefresh,
}: {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [movementFilter, setMovementFilter] = useState<'todos' | MovementType>('todos');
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

  const filteredStockpiles = data.stockpiles.filter((sp) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      sp.code.toLowerCase().includes(q) ||
      sp.material_name.toLowerCase().includes(q) ||
      sp.zone_location.toLowerCase().includes(q) ||
      sp.granulometry.toLowerCase().includes(q)
    );
  });

  const filteredMovements = data.stockMovements.filter((mv) =>
    movementFilter === 'todos' ? true : mv.movement_type === movementFilter,
  );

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
  const totalFilteredM3 = filteredStockpiles.reduce((acc, s) => acc + (s.current_m3 ?? 0), 0);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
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
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setShowNewMovement(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 shadow-xs transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Registrar Movimiento</span>
          </button>
        </div>
      </div>

      {/* Vertical Column Bar Chart for All Stockpiles */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden space-y-5">
        <div className="bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-amber-400" aria-hidden="true" />
              <span>Gráfica de Existencias por Acopio (Barras Verticales)</span>
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Comparativa de todos los acopios ({data.stockpiles.length}) con columnas verticales y código de color individual
            </p>
          </div>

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
        </div>

        <div className="p-5 pt-0 space-y-5">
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
        </div>
      </section>

      {/* Stockpiles Section Header */}
      <div className="bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Layers className="h-5 w-5 text-amber-400" aria-hidden="true" />
            <span>Fichas Individuales de Acopios y Precios</span>
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Volumen geométrico en m³, peso calculado según densidad aparente y margen económico
          </p>
        </div>
        <div className="text-xs font-mono font-semibold text-amber-400 bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-md self-start sm:self-auto">
          {filteredStockpiles.length} acopios listados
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

      {/* Movements Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 text-white">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <ArrowDownLeft className="h-5 w-5 text-amber-400" aria-hidden="true" />
              <span>Registro de Entradas, Salidas y Ajustes</span>
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Trazabilidad de pesajes en báscula y partes de planta
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-950/80 border border-slate-800 rounded-md self-start sm:self-auto">
            {(['todos', 'entrada', 'salida', 'ajuste'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setMovementFilter(type)}
                className={`px-3 py-1.5 text-xs font-bold rounded transition-colors whitespace-nowrap shrink-0 ${
                  movementFilter === type
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {type === 'todos'
                  ? 'Todos'
                  : type === 'entrada'
                    ? 'Entradas'
                    : type === 'salida'
                      ? 'Salidas'
                      : 'Ajustes'}
              </button>
            ))}
          </div>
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
      </section>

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
    </div>
  );
}
