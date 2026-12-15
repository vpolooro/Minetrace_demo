'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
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
  const [showNewStockpile, setShowNewStockpile] = useState(false);
  const [showNewMovement, setShowNewMovement] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Stockpile form state (m³ is default primary input; tons computed from m³ × density)
  const [spForm, setSpForm] = useState({
    code: '',
    material_name: '',
    granulometry: '',
    zone_location: '',
    current_m3: '0',
    density_t_m3: '1.60',
    max_capacity_tons: '12000',
    min_alert_tons: '2000',
    unit_price_eur: '12.50',
    unit_cost_eur: '6.20',
  });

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

  const spM3Num = Number(spForm.current_m3);
  const spDensityNum = Number(spForm.density_t_m3);
  const computedSpTons =
    Number.isFinite(spM3Num) && spM3Num >= 0 && Number.isFinite(spDensityNum) && spDensityNum > 0
      ? Math.round(spM3Num * spDensityNum * 100) / 100
      : 0;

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

  async function handleCreateStockpile(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/stockpiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...spForm,
          current_m3: spForm.current_m3,
          density_t_m3: spForm.density_t_m3,
          current_tons: computedSpTons,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al crear acopio');
      setShowNewStockpile(false);
      setSpForm({
        code: '',
        material_name: '',
        granulometry: '',
        zone_location: '',
        current_m3: '0',
        density_t_m3: '1.60',
        max_capacity_tons: '12000',
        min_alert_tons: '2000',
        unit_price_eur: '12.50',
        unit_cost_eur: '6.20',
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Registrar Movimiento</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setShowNewStockpile(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nuevo Acopio</span>
          </button>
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
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Registro de Entradas, Salidas y Ajustes
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Trazabilidad de pesajes en báscula y partes de planta
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start sm:self-auto">
            {(['todos', 'entrada', 'salida', 'ajuste'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setMovementFilter(type)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  movementFilter === type
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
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
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Fecha</th>
                <th className="py-2.5 px-4">Tipo</th>
                <th className="py-2.5 px-4">Acopio</th>
                <th className="py-2.5 px-4">Documento</th>
                <th className="py-2.5 px-4">Origen / Destino</th>
                <th className="py-2.5 px-4 text-right">Volumen / Tonelaje</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredMovements.map((mv) => {
                const sp = data.stockpiles.find((s) => s.id === mv.stockpile_id);
                const spDens = sp && sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
                const mvM3 = mv.tons / spDens;
                const sign = mv.movement_type === 'salida' ? '-' : '+';
                return (
                  <tr key={mv.id} className="hover:bg-slate-50 transition-colors">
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

      {/* Modal: New Stockpile */}
      {showNewStockpile && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">Nuevo Acopio de Árido</h3>
              <button
                type="button"
                onClick={() => setShowNewStockpile(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateStockpile} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código Acopio
                  </label>
                  <input
                    required
                    value={spForm.code}
                    onChange={(e) => setSpForm({ ...spForm, code: e.target.value })}
                    placeholder="AC-TU01"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Granulometría
                  </label>
                  <input
                    required
                    value={spForm.granulometry}
                    onChange={(e) => setSpForm({ ...spForm, granulometry: e.target.value })}
                    placeholder="0/32 mm"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre del Material
                </label>
                <input
                  required
                  value={spForm.material_name}
                  onChange={(e) => setSpForm({ ...spForm, material_name: e.target.value })}
                  placeholder="Todo-Uno Calizo Subbase"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ubicación en Cantera
                </label>
                <input
                  required
                  value={spForm.zone_location}
                  onChange={(e) => setSpForm({ ...spForm, zone_location: e.target.value })}
                  placeholder="Explanada Sur · Sector B"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Volumen Inicial (m³)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="0"
                    value={spForm.current_m3}
                    onChange={(e) => setSpForm({ ...spForm, current_m3: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-amber-300 bg-white rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Densidad (t/m³)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.2"
                    max="5"
                    value={spForm.density_t_m3}
                    onChange={(e) => setSpForm({ ...spForm, density_t_m3: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Toneladas (calc.)
                  </label>
                  <input
                    readOnly
                    tabIndex={-1}
                    value={`${formatNumber(computedSpTons, 2)} t`}
                    aria-label="Toneladas calculadas automáticamente"
                    className="w-full px-3 py-2 text-sm border border-slate-200 bg-slate-50 text-slate-700 rounded-md font-mono tabular-nums"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 -mt-1.5">
                El stock se introduce en m³; las toneladas se calculan automáticamente (m³ × densidad).
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Capacidad Máx (t)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="100"
                    value={spForm.max_capacity_tons}
                    onChange={(e) => setSpForm({ ...spForm, max_capacity_tons: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mín. Alerta (t)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={spForm.min_alert_tons}
                    onChange={(e) => setSpForm({ ...spForm, min_alert_tons: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Coste Medio (€/t)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={spForm.unit_cost_eur}
                    onChange={(e) => setSpForm({ ...spForm, unit_cost_eur: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PVP Venta (€/t)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={spForm.unit_price_eur}
                    onChange={(e) => setSpForm({ ...spForm, unit_price_eur: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewStockpile(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Guardar Acopio'}
                </button>
              </div>
            </form>
          </div>
        </div>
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
    </div>
  );
}
