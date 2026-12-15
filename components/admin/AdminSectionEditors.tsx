'use client';

import { useMemo, useState } from 'react';
import {
  CalendarClock,
  ClipboardClock,
  Factory,
  Fuel,
  Layers,
  Pencil,
  Save,
  Search,
  Trash2,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AttendanceLog,
  AttendanceStatus,
  ComplianceDeadline,
  DeadlineStatus,
  DeadlineType,
  ErpSnapshot,
  FleetCategory,
  FleetStatus,
  FleetUnit,
  FuelMileageLog,
  FuelType,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTask,
  MaintenanceType,
  ProductionLog,
  ShiftType,
  Stockpile,
  WorkerRole,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { getConfiguredWorkerRoles, getWorkerRoleLabel } from '@/lib/format';

interface CommonEditorProps {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
}

const FLEET_CATEGORY_LABELS: Record<FleetCategory, string> = {
  maquina: 'Maquinaria Pesada',
  camion: 'Camión / Bañera',
  furgoneta: 'Furgoneta Taller',
  coche: 'Vehículo Obra',
};

const FLEET_STATUS_LABELS: Record<FleetStatus, string> = {
  operativo: 'Operativo',
  mantenimiento: 'En Mantenimiento',
  averia: 'Avería',
  baja: 'Baja',
};

const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  en_jornada: 'En Jornada',
  completado: 'Completado',
  ausencia: 'Ausencia',
  incidencia: 'Incidencia',
};

const DEADLINE_TYPES: DeadlineType[] = [
  'ITV',
  'Seguro',
  'Tarjeta Transporte',
  'Tacógrafo',
  'Revisión Oficial',
  'Certificado CE / Industria',
  'Otro',
];

function DeleteConfirmButton({
  disabled,
  onConfirm,
  label = 'Eliminar',
}: {
  disabled: boolean;
  onConfirm: () => Promise<void>;
  label?: string;
}) {
  const [armed, setArmed] = useState(false);

  if (armed) {
    return (
      <span className="inline-flex items-center gap-1">
        <button
          type="button"
          disabled={disabled}
          onClick={async () => {
            setArmed(false);
            await onConfirm();
          }}
          className="px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-60 whitespace-nowrap"
        >
          Confirmar
        </button>
        <button
          type="button"
          onClick={() => setArmed(false)}
          className="px-2 py-1 text-[11px] font-medium border border-slate-200 text-slate-600 rounded hover:bg-slate-100"
        >
          No
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => setArmed(true)}
      aria-label={label}
      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-red-200 text-red-700 rounded hover:bg-red-50 disabled:opacity-60 whitespace-nowrap"
    >
      <Trash2 className="h-3 w-3" aria-hidden="true" />
      <span className="sr-only sm:not-sr-only">Eliminar</span>
    </button>
  );
}

// ============================================================================
// 1. MAQUINARIA: EDICIÓN COMPLETA DE PARTES DE PRODUCCIÓN Y COSTES
// ============================================================================

export function AdminMachineryRecordsPanel({
  data,
  onRefresh,
  onStatus,
  onError,
}: CommonEditorProps) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<ProductionLog | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.productionLogs;
    return data.productionLogs.filter(
      (p) =>
        p.batch_code.toLowerCase().includes(q) ||
        p.primary_machine.toLowerCase().includes(q) ||
        p.production_date.includes(q),
    );
  }, [data.productionLogs, query]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    onError('');
    try {
      const res = await erpFetch('/api/erp/production', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo actualizar el parte.');
      setEditing(null);
      onStatus(`Parte de producción "${json.batch_code}" actualizado correctamente.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al guardar cambios.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number, code: string) {
    setSaving(true);
    onError('');
    try {
      const res = await erpFetch('/api/erp/production', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo eliminar el parte.');
      onStatus(`Parte de producción "${code}" eliminado.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Factory className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span>Edición de Partes de Producción y Maquinaria ({data.productionLogs.length})</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Modifique lote, fecha, turno, máquina, toneladas, horas operativas y desglose completo de costes
          </p>
        </div>
        <div className="relative w-full sm:w-60">
          <Search
            className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar lote o máquina..."
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4">Lote · Fecha</th>
              <th className="py-2.5 px-4">Máquina / Acopio</th>
              <th className="py-2.5 px-4 text-right">Producción</th>
              <th className="py-2.5 px-4 text-right">Coste Total</th>
              <th className="py-2.5 px-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                  No hay partes de producción que coincidan con el filtro.
                </td>
              </tr>
            ) : (
              filtered.map((p) => {
                const sp = data.stockpiles.find((s) => s.id === p.stockpile_id);
                const totalCost =
                  p.energy_cost_eur +
                  p.blasting_cost_eur +
                  p.wear_parts_cost_eur +
                  p.labor_cost_eur +
                  p.maintenance_alloc_eur;
                return (
                  <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {p.batch_code}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {p.production_date} · {p.shift}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-xs font-medium text-slate-900">{p.primary_machine}</div>
                      <div className="text-xs text-slate-500">
                        {sp ? `${sp.code} · ${sp.material_name}` : `Acopio #${p.stockpile_id}`}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                      <div className="font-semibold text-slate-900">
                        {p.tons_produced.toLocaleString('es-ES')} t
                      </div>
                      <div className="text-slate-500">{p.operating_hours} h</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                      <div className="font-semibold text-slate-900">
                        {totalCost.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                      </div>
                      <div className="text-slate-500">
                        {p.tons_produced > 0
                          ? `${(totalCost / p.tons_produced).toFixed(2)} €/t`
                          : '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEditing({ ...p })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        <span>Editar</span>
                      </button>
                      <DeleteConfirmButton
                        disabled={saving}
                        onConfirm={() => handleDelete(p.id, p.batch_code)}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Parte de Producción — {editing.batch_code}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Código Lote</label>
                  <input
                    required
                    value={editing.batch_code}
                    onChange={(e) => setEditing({ ...editing, batch_code: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
                  <input
                    required
                    type="date"
                    value={editing.production_date}
                    onChange={(e) => setEditing({ ...editing, production_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Turno</label>
                  <select
                    value={editing.shift}
                    onChange={(e) =>
                      setEditing({ ...editing, shift: e.target.value as ShiftType })
                    }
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
                    Máquina Principal / Planta
                  </label>
                  <input
                    required
                    value={editing.primary_machine}
                    onChange={(e) => setEditing({ ...editing, primary_machine: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Acopio Destino
                  </label>
                  <select
                    value={editing.stockpile_id}
                    onChange={(e) =>
                      setEditing({ ...editing, stockpile_id: Number(e.target.value) })
                    }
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

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Toneladas Producidas
                  </label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="0"
                    value={editing.tons_produced}
                    onChange={(e) =>
                      setEditing({ ...editing, tons_produced: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Operativas
                  </label>
                  <input
                    required
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={editing.operating_hours}
                    onChange={(e) =>
                      setEditing({ ...editing, operating_hours: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Energía / Gasóleo (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editing.energy_cost_eur}
                    onChange={(e) =>
                      setEditing({ ...editing, energy_cost_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Voladura / Explosivos (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editing.blasting_cost_eur}
                    onChange={(e) =>
                      setEditing({ ...editing, blasting_cost_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Desgaste / Repuestos (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editing.wear_parts_cost_eur}
                    onChange={(e) =>
                      setEditing({ ...editing, wear_parts_cost_eur: Number(e.target.value) })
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
                    value={editing.labor_cost_eur}
                    onChange={(e) =>
                      setEditing({ ...editing, labor_cost_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Imputación Mantenimiento (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editing.maintenance_alloc_eur}
                    onChange={(e) =>
                      setEditing({ ...editing, maintenance_alloc_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observaciones
                </label>
                <input
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

// ============================================================================
// 2. ACOPIOS E INVENTARIO: EDICIÓN COMPLETA DE TODOS LOS ACOPIOS
// ============================================================================

export function AdminInventoryRecordsPanel({
  data,
  onRefresh,
  onStatus,
  onError,
}: CommonEditorProps) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Stockpile | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.stockpiles;
    return data.stockpiles.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.material_name.toLowerCase().includes(q) ||
        s.zone_location.toLowerCase().includes(q),
    );
  }, [data.stockpiles, query]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    onError('');
    try {
      const res = await erpFetch('/api/erp/stockpiles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo actualizar el acopio.');
      setEditing(null);
      onStatus(`Acopio "${json.code} · ${json.material_name}" actualizado.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al guardar cambios.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number, code: string) {
    setSaving(true);
    onError('');
    try {
      const res = await erpFetch('/api/erp/stockpiles', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo eliminar el acopio.');
      onStatus(`Acopio "${code}" eliminado.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Layers className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span>Edición de Acopios y Tarifas ({data.stockpiles.length})</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Edite código, material, granulometría, zona, volumen (m³) y densidad (t/m³) con cálculo automático de toneladas, capacidad máxima, alerta mínima y tarifas
          </p>
        </div>
        <div className="relative w-full sm:w-60">
          <Search
            className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar acopio o zona..."
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4">Código · Material</th>
              <th className="py-2.5 px-4">Granulometría · Zona</th>
              <th className="py-2.5 px-4 text-right">Volumen · Densidad</th>
              <th className="py-2.5 px-4 text-right">Toneladas (calc.) / Cap.</th>
              <th className="py-2.5 px-4 text-right">Precio / Coste</th>
              <th className="py-2.5 px-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                  No se encontraron acopios.
                </td>
              </tr>
            ) : (
              filtered.map((s) => {
                const density = s.density_t_m3 > 0 ? s.density_t_m3 : 1.6;
                const m3 =
                  Number.isFinite(s.current_m3) && s.current_m3 >= 0
                    ? s.current_m3
                    : Math.round((s.current_tons / density) * 100) / 100;
                return (
                <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                  <td className="py-2.5 px-4">
                    <div className="font-mono text-xs font-semibold text-slate-900">{s.code}</div>
                    <div className="text-xs font-medium text-slate-700">{s.material_name}</div>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">
                    <div>{s.granulometry}</div>
                    <div className="text-slate-400">{s.zone_location}</div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                    <div className="font-semibold text-slate-900">
                      {m3.toLocaleString('es-ES', { maximumFractionDigits: 1 })} m³
                    </div>
                    <div className="text-slate-500">{density.toFixed(2)} t/m³</div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                    <div className="font-semibold text-amber-700">
                      {s.current_tons.toLocaleString('es-ES')} /{' '}
                      {s.max_capacity_tons.toLocaleString('es-ES')} t
                    </div>
                    <div className="text-slate-500">
                      Mín: {s.min_alert_tons.toLocaleString('es-ES')} t
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                    <div className="font-semibold text-emerald-700">
                      {s.unit_price_eur.toFixed(2)} €/t
                    </div>
                    <div className="text-slate-500">Coste: {s.unit_cost_eur.toFixed(2)} €/t</div>
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setEditing({ ...s })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                    <DeleteConfirmButton
                      disabled={saving}
                      onConfirm={() => handleDelete(s.id, s.code)}
                    />
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Acopio — {editing.code}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Código</label>
                  <input
                    required
                    value={editing.code}
                    onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Material / Producto
                  </label>
                  <input
                    required
                    value={editing.material_name}
                    onChange={(e) => setEditing({ ...editing, material_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Granulometría
                  </label>
                  <input
                    required
                    value={editing.granulometry}
                    onChange={(e) => setEditing({ ...editing, granulometry: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Zona / Ubicación en Cantera
                  </label>
                  <input
                    required
                    value={editing.zone_location}
                    onChange={(e) => setEditing({ ...editing, zone_location: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Volumen Actual (m³)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="0"
                    value={editing.current_m3}
                    onChange={(e) => {
                      const nextM3 = Number(e.target.value);
                      const dens = editing.density_t_m3 > 0 ? editing.density_t_m3 : 1.6;
                      setEditing({
                        ...editing,
                        current_m3: nextM3,
                        current_tons: Math.round(nextM3 * dens * 100) / 100,
                      });
                    }}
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
                    value={editing.density_t_m3}
                    onChange={(e) => {
                      const nextDens = Number(e.target.value);
                      const nextTons =
                        nextDens > 0
                          ? Math.round(editing.current_m3 * nextDens * 100) / 100
                          : editing.current_tons;
                      setEditing({
                        ...editing,
                        density_t_m3: nextDens,
                        current_tons: nextTons,
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Toneladas Calculadas (t)
                  </label>
                  <input
                    readOnly
                    tabIndex={-1}
                    value={`${editing.current_tons.toLocaleString('es-ES', {
                      maximumFractionDigits: 2,
                    })} t`}
                    aria-label="Toneladas calculadas automáticamente según m³ y densidad"
                    className="w-full px-3 py-2 text-sm border border-slate-200 bg-slate-50 text-slate-700 rounded-md font-mono tabular-nums"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 -mt-2">
                El volumen en m³ es el dato principal; al modificar los m³ o la densidad, las toneladas se recalculan automáticamente (m³ × densidad).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Capacidad Máxima (t)
                  </label>
                  <input
                    required
                    type="number"
                    step="10"
                    min="100"
                    value={editing.max_capacity_tons}
                    onChange={(e) =>
                      setEditing({ ...editing, max_capacity_tons: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Alerta Mínima (t)
                  </label>
                  <input
                    required
                    type="number"
                    step="10"
                    min="0"
                    value={editing.min_alert_tons}
                    onChange={(e) =>
                      setEditing({ ...editing, min_alert_tons: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Precio Venta (€/t)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={editing.unit_price_eur}
                    onChange={(e) =>
                      setEditing({ ...editing, unit_price_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Coste Producción (€/t)
                  </label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={editing.unit_cost_eur}
                    onChange={(e) =>
                      setEditing({ ...editing, unit_cost_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Guardando...' : 'Guardar Acopio'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

// ============================================================================
// 3. FLOTAS DE VEHÍCULOS: EDICIÓN COMPLETA DE UNIDADES, TALLER, PLAZOS Y FUEL
// ============================================================================

export function AdminFleetRecordsPanel({
  data,
  onRefresh,
  onStatus,
  onError,
}: CommonEditorProps) {
  const [subTab, setSubTab] = useState<'units' | 'maintenance' | 'deadlines' | 'fuel'>('units');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const [editUnit, setEditUnit] = useState<FleetUnit | null>(null);
  const [editTask, setEditTask] = useState<MaintenanceTask | null>(null);
  const [editDeadline, setEditDeadline] = useState<ComplianceDeadline | null>(null);
  const [editFuel, setEditFuel] = useState<FuelMileageLog | null>(null);

  const unitMap = useMemo(() => {
    const m = new Map<number, FleetUnit>();
    for (const u of data.fleetUnits) m.set(u.id, u);
    return m;
  }, [data.fleetUnits]);

  const filteredUnits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.fleetUnits;
    return data.fleetUnits.filter(
      (u) =>
        u.internal_code.toLowerCase().includes(q) ||
        u.brand_model.toLowerCase().includes(q) ||
        u.license_plate.toLowerCase().includes(q) ||
        u.assigned_driver.toLowerCase().includes(q),
    );
  }, [data.fleetUnits, query]);

  async function savePatch(url: string, payload: unknown, successMsg: string, close: () => void) {
    setSaving(true);
    onError('');
    try {
      const res = await erpFetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo guardar el registro.');
      close();
      onStatus(successMsg);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al guardar cambios.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteRecord(url: string, id: number, successMsg: string) {
    setSaving(true);
    onError('');
    try {
      const res = await erpFetch(url, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo eliminar el registro.');
      onStatus(successMsg);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      <div className="px-5 py-4 border-b border-slate-200 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Truck className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <span>Edición Completa de Flota, Taller, Plazos y Combustible</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Modifique cualquier parámetro técnico de vehículos, órdenes de mantenimiento, vencimientos ITV/seguros o repostajes
            </p>
          </div>
          {subTab === 'units' && (
            <div className="relative w-full sm:w-56">
              <Search
                className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar matrícula o código..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
          )}
        </div>

        {/* Sub-selector tabs */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {(
            [
              { id: 'units', label: `Unidades (${data.fleetUnits.length})`, icon: Truck },
              {
                id: 'maintenance',
                label: `Mantenimiento (${data.maintenanceTasks.length})`,
                icon: Wrench,
              },
              {
                id: 'deadlines',
                label: `Plazos ITV/Seguros (${data.complianceDeadlines.length})`,
                icon: CalendarClock,
              },
              { id: 'fuel', label: `Repostajes (${data.fuelMileageLogs.length})`, icon: Fuel },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SUBTAB 1: FLEET UNITS */}
      {subTab === 'units' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Código · Unidad</th>
                <th className="py-2.5 px-4">Matrícula · Bastidor</th>
                <th className="py-2.5 px-4">Conductor · Zona</th>
                <th className="py-2.5 px-4 text-right">Km / Horas · Estado</th>
                <th className="py-2.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredUnits.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50 transition-colors">
                  <td className="py-2.5 px-4">
                    <div className="font-mono text-xs font-semibold text-slate-900">
                      {u.internal_code} · {FLEET_CATEGORY_LABELS[u.category]}
                    </div>
                    <div className="text-xs text-slate-700">
                      {u.brand_model} ({u.year})
                    </div>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs">
                    <div className="font-semibold text-slate-800">{u.license_plate}</div>
                    <div className="text-slate-400 truncate max-w-[160px]">{u.vin_chassis}</div>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">
                    <div>{u.assigned_driver}</div>
                    <div className="text-slate-400">
                      {u.quarry_zone} · {u.fuel_type}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                    <div className="text-slate-800">
                      {u.current_km.toLocaleString('es-ES')} km ·{' '}
                      {u.current_hours.toLocaleString('es-ES')} h
                    </div>
                    <div
                      className={
                        u.status === 'operativo'
                          ? 'text-emerald-700 font-medium'
                          : u.status === 'averia'
                            ? 'text-red-700 font-medium'
                            : 'text-amber-700 font-medium'
                      }
                    >
                      {FLEET_STATUS_LABELS[u.status]}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setEditUnit({ ...u })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                    <DeleteConfirmButton
                      disabled={saving}
                      onConfirm={() =>
                        deleteRecord(
                          '/api/erp/fleet',
                          u.id,
                          `Unidad "${u.internal_code}" eliminada.`,
                        )
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SUBTAB 2: MAINTENANCE TASKS */}
      {subTab === 'maintenance' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Unidad · Orden</th>
                <th className="py-2.5 px-4">Tipo · Taller</th>
                <th className="py-2.5 px-4">Fechas · Estado</th>
                <th className="py-2.5 px-4 text-right">Coste Total</th>
                <th className="py-2.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data.maintenanceTasks.map((t) => {
                const u = unitMap.get(t.unit_id);
                return (
                  <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="text-xs font-semibold text-slate-900">{t.title}</div>
                      <div className="font-mono text-xs text-slate-500">
                        {u ? `${u.internal_code} · ${u.brand_model}` : `Unidad #${t.unit_id}`}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      <div className="capitalize">
                        {t.task_type} · Prioridad {t.priority}
                      </div>
                      <div className="text-slate-400">{t.workshop_provider}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs font-mono tabular-nums">
                      <div>{t.scheduled_date}</div>
                      <div className="text-slate-500 capitalize">{t.status.replace('_', ' ')}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                      {(t.parts_cost_eur + t.labor_cost_eur).toLocaleString('es-ES', {
                        minimumFractionDigits: 2,
                      })}{' '}
                      €
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEditTask({ ...t })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        <span>Editar</span>
                      </button>
                      <DeleteConfirmButton
                        disabled={saving}
                        onConfirm={() =>
                          deleteRecord(
                            '/api/erp/maintenance',
                            t.id,
                            `Orden "${t.title}" eliminada.`,
                          )
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* SUBTAB 3: DEADLINES */}
      {subTab === 'deadlines' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Unidad · Tipo</th>
                <th className="py-2.5 px-4">Referencia · Entidad</th>
                <th className="py-2.5 px-4">Vencimiento · Alerta</th>
                <th className="py-2.5 px-4 text-right">Coste Anual</th>
                <th className="py-2.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data.complianceDeadlines.map((d) => {
                const u = unitMap.get(d.unit_id);
                return (
                  <tr key={d.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="text-xs font-semibold text-slate-900">{d.deadline_type}</div>
                      <div className="font-mono text-xs text-slate-500">
                        {u ? `${u.internal_code} · ${u.license_plate}` : `Unidad #${d.unit_id}`}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      <div className="font-mono text-slate-800">{d.reference_number}</div>
                      <div className="text-slate-500">{d.issuer}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs font-mono tabular-nums">
                      <div className="font-semibold text-slate-900">{d.due_date}</div>
                      <div className="text-slate-500">
                        Preaviso {d.alert_days_before} d · {d.status}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                      {d.annual_cost_eur.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEditDeadline({ ...d })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        <span>Editar</span>
                      </button>
                      <DeleteConfirmButton
                        disabled={saving}
                        onConfirm={() =>
                          deleteRecord(
                            '/api/erp/deadlines',
                            d.id,
                            `Plazo "${d.deadline_type}" eliminado.`,
                          )
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* SUBTAB 4: FUEL LOGS */}
      {subTab === 'fuel' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Fecha · Unidad</th>
                <th className="py-2.5 px-4">Conductor</th>
                <th className="py-2.5 px-4 text-right">Litros · Precio</th>
                <th className="py-2.5 px-4 text-right">Km / Horas</th>
                <th className="py-2.5 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data.fuelMileageLogs.map((f) => {
                const u = unitMap.get(f.unit_id);
                return (
                  <tr key={f.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {f.log_date}
                      </div>
                      <div className="text-xs text-slate-500">
                        {u ? `${u.internal_code} · ${u.brand_model}` : `Unidad #${f.unit_id}`}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">{f.driver_name}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                      <div className="font-semibold text-slate-900">
                        {f.fuel_liters} L · {f.total_fuel_cost_eur.toFixed(2)} €
                      </div>
                      <div className="text-slate-500">{f.fuel_price_eur_l.toFixed(3)} €/L</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                      <div>{f.odometer_km.toLocaleString('es-ES')} km</div>
                      <div>{f.engine_hours.toLocaleString('es-ES')} h</div>
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEditFuel({ ...f })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        <span>Editar</span>
                      </button>
                      <DeleteConfirmButton
                        disabled={saving}
                        onConfirm={() =>
                          deleteRecord('/api/erp/fuel', f.id, 'Registro de repostaje eliminado.')
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL: EDIT FLEET UNIT (ALL 15 FIELDS) */}
      {editUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Unidad de Flota — {editUnit.internal_code}
              </h3>
              <button
                type="button"
                onClick={() => setEditUnit(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                savePatch(
                  '/api/erp/fleet',
                  editUnit,
                  `Unidad "${editUnit.internal_code}" actualizada.`,
                  () => setEditUnit(null),
                );
              }}
              className="mt-4 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código Interno
                  </label>
                  <input
                    required
                    value={editUnit.internal_code}
                    onChange={(e) => setEditUnit({ ...editUnit, internal_code: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Categoría</label>
                  <select
                    value={editUnit.category}
                    onChange={(e) =>
                      setEditUnit({ ...editUnit, category: e.target.value as FleetCategory })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {Object.entries(FLEET_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estado</label>
                  <select
                    value={editUnit.status}
                    onChange={(e) =>
                      setEditUnit({ ...editUnit, status: e.target.value as FleetStatus })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {Object.entries(FLEET_STATUS_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Marca y Modelo
                  </label>
                  <input
                    required
                    value={editUnit.brand_model}
                    onChange={(e) => setEditUnit({ ...editUnit, brand_model: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Año</label>
                  <input
                    required
                    type="number"
                    min="1980"
                    max="2035"
                    value={editUnit.year}
                    onChange={(e) => setEditUnit({ ...editUnit, year: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Matrícula</label>
                  <input
                    required
                    value={editUnit.license_plate}
                    onChange={(e) => setEditUnit({ ...editUnit, license_plate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bastidor / VIN
                  </label>
                  <input
                    required
                    value={editUnit.vin_chassis}
                    onChange={(e) => setEditUnit({ ...editUnit, vin_chassis: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha Adquisición
                  </label>
                  <input
                    type="date"
                    value={editUnit.acquisition_date}
                    onChange={(e) =>
                      setEditUnit({ ...editUnit, acquisition_date: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Conductor / Maquinista Asignado
                  </label>
                  <input
                    value={editUnit.assigned_driver}
                    onChange={(e) => setEditUnit({ ...editUnit, assigned_driver: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Zona Asignada
                  </label>
                  <input
                    value={editUnit.quarry_zone}
                    onChange={(e) => setEditUnit({ ...editUnit, quarry_zone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Combustible
                  </label>
                  <select
                    value={editUnit.fuel_type}
                    onChange={(e) =>
                      setEditUnit({ ...editUnit, fuel_type: e.target.value as FuelType })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="Gasóleo B">Gasóleo B</option>
                    <option value="Gasóleo A">Gasóleo A</option>
                    <option value="Híbrido">Híbrido</option>
                    <option value="Eléctrico">Eléctrico</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kilometraje Actual (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editUnit.current_km}
                    onChange={(e) =>
                      setEditUnit({ ...editUnit, current_km: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Motor Actuales (h)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editUnit.current_hours}
                    onChange={(e) =>
                      setEditUnit({ ...editUnit, current_hours: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notas Técnicas / Diarias
                </label>
                <textarea
                  rows={2}
                  value={editUnit.daily_notes}
                  onChange={(e) => setEditUnit({ ...editUnit, daily_notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditUnit(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Guardando...' : 'Guardar Unidad'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT MAINTENANCE TASK */}
      {editTask && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Orden de Mantenimiento
              </h3>
              <button
                type="button"
                onClick={() => setEditTask(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                savePatch(
                  '/api/erp/maintenance',
                  { ...editTask, full_edit: true },
                  `Orden de mantenimiento "${editTask.title}" actualizada.`,
                  () => setEditTask(null),
                );
              }}
              className="mt-4 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unidad</label>
                  <select
                    value={editTask.unit_id}
                    onChange={(e) => setEditTask({ ...editTask, unit_id: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.fleetUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.internal_code} · {u.brand_model}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Título</label>
                  <input
                    required
                    value={editTask.title}
                    onChange={(e) => setEditTask({ ...editTask, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tipo</label>
                  <select
                    value={editTask.task_type}
                    onChange={(e) =>
                      setEditTask({ ...editTask, task_type: e.target.value as MaintenanceType })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="preventivo">Preventivo</option>
                    <option value="correctivo">Correctivo</option>
                    <option value="averia">Avería</option>
                    <option value="revision">Revisión</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estado</label>
                  <select
                    value={editTask.status}
                    onChange={(e) =>
                      setEditTask({ ...editTask, status: e.target.value as MaintenanceStatus })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="previsto">Previsto</option>
                    <option value="en_curso">En curso</option>
                    <option value="completado">Completado</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Prioridad</label>
                  <select
                    value={editTask.priority}
                    onChange={(e) =>
                      setEditTask({ ...editTask, priority: e.target.value as MaintenancePriority })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="baja">Baja</option>
                    <option value="media">Media</option>
                    <option value="alta">Alta</option>
                    <option value="critica">Crítica</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha Prevista
                  </label>
                  <input
                    type="date"
                    value={editTask.scheduled_date}
                    onChange={(e) => setEditTask({ ...editTask, scheduled_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha Cierre
                  </label>
                  <input
                    type="date"
                    value={editTask.completed_date || ''}
                    onChange={(e) =>
                      setEditTask({ ...editTask, completed_date: e.target.value || null })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Repuestos (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editTask.parts_cost_eur}
                    onChange={(e) =>
                      setEditTask({ ...editTask, parts_cost_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mano Obra (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editTask.labor_cost_eur}
                    onChange={(e) =>
                      setEditTask({ ...editTask, labor_cost_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Taller / Proveedor
                  </label>
                  <input
                    value={editTask.workshop_provider}
                    onChange={(e) =>
                      setEditTask({ ...editTask, workshop_provider: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Km</label>
                  <input
                    type="number"
                    min="0"
                    value={editTask.odometer_km}
                    onChange={(e) =>
                      setEditTask({ ...editTask, odometer_km: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Horas</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editTask.engine_hours}
                    onChange={(e) =>
                      setEditTask({ ...editTask, engine_hours: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Descripción</label>
                <textarea
                  rows={2}
                  value={editTask.description}
                  onChange={(e) => setEditTask({ ...editTask, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditTask(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Guardando...' : 'Guardar Orden'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT COMPLIANCE DEADLINE */}
      {editDeadline && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Plazo / Vencimiento
              </h3>
              <button
                type="button"
                onClick={() => setEditDeadline(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                savePatch(
                  '/api/erp/deadlines',
                  { ...editDeadline, full_edit: true },
                  `Plazo "${editDeadline.deadline_type}" actualizado.`,
                  () => setEditDeadline(null),
                );
              }}
              className="mt-4 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unidad</label>
                  <select
                    value={editDeadline.unit_id}
                    onChange={(e) =>
                      setEditDeadline({ ...editDeadline, unit_id: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.fleetUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.internal_code} · {u.brand_model}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tipo</label>
                  <select
                    value={editDeadline.deadline_type}
                    onChange={(e) =>
                      setEditDeadline({
                        ...editDeadline,
                        deadline_type: e.target.value as DeadlineType,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {DEADLINE_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {dt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nº Referencia / Póliza
                  </label>
                  <input
                    required
                    value={editDeadline.reference_number}
                    onChange={(e) =>
                      setEditDeadline({ ...editDeadline, reference_number: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Entidad / Aseguradora
                  </label>
                  <input
                    required
                    value={editDeadline.issuer}
                    onChange={(e) => setEditDeadline({ ...editDeadline, issuer: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vencimiento
                  </label>
                  <input
                    required
                    type="date"
                    value={editDeadline.due_date}
                    onChange={(e) =>
                      setEditDeadline({ ...editDeadline, due_date: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preaviso (días)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="180"
                    value={editDeadline.alert_days_before}
                    onChange={(e) =>
                      setEditDeadline({
                        ...editDeadline,
                        alert_days_before: Number(e.target.value),
                      })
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
                    value={editDeadline.annual_cost_eur}
                    onChange={(e) =>
                      setEditDeadline({
                        ...editDeadline,
                        annual_cost_eur: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estado</label>
                  <select
                    value={editDeadline.status}
                    onChange={(e) =>
                      setEditDeadline({
                        ...editDeadline,
                        status: e.target.value as DeadlineStatus,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="vigente">Vigente</option>
                    <option value="renovado">Renovado</option>
                    <option value="vencido">Vencido</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notas</label>
                <input
                  value={editDeadline.notes}
                  onChange={(e) => setEditDeadline({ ...editDeadline, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditDeadline(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Guardando...' : 'Guardar Plazo'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT FUEL LOG */}
      {editFuel && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Registro de Combustible y Kilometraje
              </h3>
              <button
                type="button"
                onClick={() => setEditFuel(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                savePatch(
                  '/api/erp/fuel',
                  editFuel,
                  'Registro de combustible actualizado.',
                  () => setEditFuel(null),
                );
              }}
              className="mt-4 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unidad</label>
                  <select
                    value={editFuel.unit_id}
                    onChange={(e) => setEditFuel({ ...editFuel, unit_id: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.fleetUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.internal_code} · {u.brand_model}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
                  <input
                    required
                    type="date"
                    value={editFuel.log_date}
                    onChange={(e) => setEditFuel({ ...editFuel, log_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Litros</label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="0"
                    value={editFuel.fuel_liters}
                    onChange={(e) =>
                      setEditFuel({ ...editFuel, fuel_liters: Number(e.target.value) })
                    }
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
                    min="0"
                    value={editFuel.fuel_price_eur_l}
                    onChange={(e) =>
                      setEditFuel({ ...editFuel, fuel_price_eur_l: Number(e.target.value) })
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
                    value={editFuel.other_expense_eur}
                    onChange={(e) =>
                      setEditFuel({ ...editFuel, other_expense_eur: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Conductor</label>
                  <input
                    required
                    value={editFuel.driver_name}
                    onChange={(e) => setEditFuel({ ...editFuel, driver_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Odómetro (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editFuel.odometer_km}
                    onChange={(e) =>
                      setEditFuel({ ...editFuel, odometer_km: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Km Recorridos
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editFuel.km_traveled}
                    onChange={(e) =>
                      setEditFuel({ ...editFuel, km_traveled: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Motor
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editFuel.engine_hours}
                    onChange={(e) =>
                      setEditFuel({ ...editFuel, engine_hours: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Trabajadas
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editFuel.hours_worked}
                    onChange={(e) =>
                      setEditFuel({ ...editFuel, hours_worked: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notas</label>
                <input
                  value={editFuel.notes}
                  onChange={(e) => setEditFuel({ ...editFuel, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditFuel(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Guardando...' : 'Guardar Repostaje'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

// ============================================================================
// 4. CONTROL DE PRESENCIA: EDICIÓN COMPLETA DE FICHAJES Y JORNADAS
// ============================================================================

export function AdminPresenceRecordsPanel({
  data,
  onRefresh,
  onStatus,
  onError,
}: CommonEditorProps) {
  const [workerFilter, setWorkerFilter] = useState<string>('all');
  const [editing, setEditing] = useState<(AttendanceLog & { manual_worked_hours: string }) | null>(
    null,
  );
  const [saving, setSaving] = useState(false);

  const workerMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const w of data.workers) m.set(w.id, `${w.full_name} (${w.employee_code})`);
    return m;
  }, [data.workers]);

  const filtered = useMemo(() => {
    if (workerFilter === 'all') return data.attendanceLogs;
    const id = Number(workerFilter);
    return data.attendanceLogs.filter((l) => l.worker_id === id);
  }, [data.attendanceLogs, workerFilter]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    onError('');
    try {
      const res = await erpFetch('/api/erp/attendance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...editing,
          full_edit: true,
          manual_worked_hours:
            editing.manual_worked_hours.trim() !== '' ? Number(editing.manual_worked_hours) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo actualizar el fichaje.');
      setEditing(null);
      onStatus('Registro de presencia actualizado correctamente.');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al guardar fichaje.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    setSaving(true);
    onError('');
    try {
      const res = await erpFetch('/api/erp/attendance', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo eliminar el fichaje.');
      onStatus('Registro de fichaje eliminado.');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setSaving(false);
    }
  }

  function toggleUnitId(unitId: number) {
    if (!editing) return;
    const exists = editing.used_unit_ids.includes(unitId);
    const nextIds = exists
      ? editing.used_unit_ids.filter((x) => x !== unitId)
      : [...editing.used_unit_ids, unitId];
    setEditing({ ...editing, used_unit_ids: nextIds });
  }

  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <ClipboardClock className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span>Edición de Registros de Fichajes y Jornadas ({data.attendanceLogs.length})</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Corrija horarios de entrada/salida, pausas, horas computadas, centro, zona, puesto, equipos utilizados o incidencias
          </p>
        </div>
        <select
          value={workerFilter}
          onChange={(e) => setWorkerFilter(e.target.value)}
          className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white sm:w-64"
          aria-label="Filtrar fichajes por trabajador"
        >
          <option value="all">Todos los trabajadores</option>
          {data.workers.map((w) => (
            <option key={w.id} value={w.id}>
              {w.full_name} ({w.employee_code})
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4">Fecha · Trabajador</th>
              <th className="py-2.5 px-4">Centro · Zona · Puesto</th>
              <th className="py-2.5 px-4">Horario · Pausa</th>
              <th className="py-2.5 px-4 text-right">Horas · Estado</th>
              <th className="py-2.5 px-4 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                  No hay registros de fichajes para este filtro.
                </td>
              </tr>
            ) : (
              filtered.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50 transition-colors">
                  <td className="py-2.5 px-4">
                    <div className="font-mono text-xs font-semibold text-slate-900">
                      {l.work_date}
                    </div>
                    <div className="text-xs text-slate-700">
                      {workerMap.get(l.worker_id) ?? `Trabajador #${l.worker_id}`}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">
                    <div>
                      {l.work_center} ·{' '}
                      {getWorkerRoleLabel(l.role_performed, data.settings.general.worker_roles)}
                    </div>
                    <div className="text-slate-400 truncate max-w-[240px]">
                      {l.work_zone || 'Sin zona'}
                      {l.used_equipment ? ` · ${l.used_equipment}` : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-700">
                    <div>
                      {l.clock_in} – {l.clock_out || 'Abierto'}
                    </div>
                    <div className="text-slate-400">Pausa: {l.break_minutes} min</div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                    <div className="font-semibold text-slate-900">
                      {l.worked_hours.toFixed(2)} h
                      {l.overtime_hours > 0 ? ` (+${l.overtime_hours.toFixed(2)} extra)` : ''}
                    </div>
                    <div className="text-slate-500">{ATTENDANCE_STATUS_LABELS[l.status]}</div>
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setEditing({ ...l, manual_worked_hours: '' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                    <DeleteConfirmButton
                      disabled={saving}
                      onConfirm={() => handleDelete(l.id)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Registro de Presencia — {editing.work_date}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Trabajador
                  </label>
                  <select
                    value={editing.worker_id}
                    onChange={(e) =>
                      setEditing({ ...editing, worker_id: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {data.workers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.full_name} ({w.employee_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
                  <input
                    required
                    type="date"
                    value={editing.work_date}
                    onChange={(e) => setEditing({ ...editing, work_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Puesto Desempeñado
                  </label>
                  <select
                    value={editing.role_performed}
                    onChange={(e) =>
                      setEditing({ ...editing, role_performed: e.target.value as WorkerRole })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {(() => {
                      const roles = getConfiguredWorkerRoles(data.settings.general.worker_roles);
                      const hasCurrent = roles.some((r) => r.code === editing.role_performed);
                      return (
                        <>
                          {!hasCurrent && editing.role_performed && (
                            <option value={editing.role_performed}>
                              {getWorkerRoleLabel(
                                editing.role_performed,
                                data.settings.general.worker_roles,
                              )}
                            </option>
                          )}
                          {roles.map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.label}
                              {!r.active ? ' (inactivo)' : ''}
                            </option>
                          ))}
                        </>
                      );
                    })()}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Centro de Trabajo
                  </label>
                  <input
                    required
                    value={editing.work_center}
                    onChange={(e) => setEditing({ ...editing, work_center: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Zona de Trabajo
                  </label>
                  <input
                    value={editing.work_zone}
                    onChange={(e) => setEditing({ ...editing, work_zone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Entrada</label>
                  <input
                    required
                    type="time"
                    value={editing.clock_in}
                    onChange={(e) => setEditing({ ...editing, clock_in: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Salida</label>
                  <input
                    type="time"
                    value={editing.clock_out || ''}
                    onChange={(e) =>
                      setEditing({ ...editing, clock_out: e.target.value || null })
                    }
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
                    value={editing.break_minutes}
                    onChange={(e) =>
                      setEditing({ ...editing, break_minutes: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Manuales
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    max="24"
                    placeholder="Auto"
                    value={editing.manual_worked_hours}
                    onChange={(e) =>
                      setEditing({ ...editing, manual_worked_hours: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estado</label>
                  <select
                    value={editing.status}
                    onChange={(e) =>
                      setEditing({ ...editing, status: e.target.value as AttendanceStatus })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {Object.entries(ATTENDANCE_STATUS_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Etiqueta de Turno
                  </label>
                  <input
                    value={editing.shift_label}
                    onChange={(e) => setEditing({ ...editing, shift_label: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Equipos / Maquinaria (Texto)
                  </label>
                  <input
                    value={editing.used_equipment}
                    onChange={(e) => setEditing({ ...editing, used_equipment: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Unidades de Flota Vinculadas
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 border border-slate-200 rounded-md bg-slate-50">
                  {data.fleetUnits.map((u) => {
                    const selected = editing.used_unit_ids.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => toggleUnitId(u.id)}
                        className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                          selected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {u.internal_code} · {u.brand_model}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observaciones / Incidencias
                </label>
                <input
                  value={editing.notes}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Guardando...' : 'Guardar Fichaje'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
