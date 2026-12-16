'use client';

import { useMemo, useState } from 'react';
import {
  CalendarClock,
  ClipboardClock,
  Factory,
  Fuel,
  Layers,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  Truck,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AttendanceLog,
  AttendanceStatus,
  ComplianceDeadline,
  ContractBillingUnit,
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
import {
  CONTRACT_BILLING_LABELS,
  formatCurrency,
  formatDateEs,
  formatNumber,
  getConfiguredWorkerRoles,
  getWorkerRoleLabel,
} from '@/lib/format';
import { downloadErpPdfReport } from '@/lib/pdf-reports';
import { MultiSelectFilter } from '@/components/MultiSelectFilter';
import { PdfExportButton } from '@/components/PdfExportButton';
import { CollapsibleSection } from '@/components/CollapsibleSection';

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
  alquiler: 'Alquiler',
  contrata: 'Contrata',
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
    <>
      <CollapsibleSection
        title={`Edición de Partes de Producción y Maquinaria (${data.productionLogs.length})`}
        subtitle="Modifique lote, fecha, turno, máquina, toneladas, horas operativas y desglose completo de costes"
        icon={<Factory className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        defaultOpen={false}
        headerActions={
          <div className="relative w-full sm:w-60">
            <Search
              className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar lote o máquina..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-700 bg-slate-800 text-white placeholder-slate-400 rounded-md"
            />
          </div>
        }
      >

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
                  <tr key={p.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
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
      </CollapsibleSection>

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
    </>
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
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createForm, setCreateForm] = useState({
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

  const computedCreateTons = useMemo(() => {
    const m3 = Number(createForm.current_m3);
    const d = Number(createForm.density_t_m3);
    if (!Number.isFinite(m3) || !Number.isFinite(d) || m3 < 0 || d <= 0) return 0;
    return Math.round(m3 * d * 100) / 100;
  }, [createForm.current_m3, createForm.density_t_m3]);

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

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const m3 = Number(createForm.current_m3) || 0;
      const density = Number(createForm.density_t_m3) || 1.6;
      const res = await erpFetch('/api/erp/stockpiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: createForm.code.trim(),
          material_name: createForm.material_name.trim(),
          granulometry: createForm.granulometry.trim(),
          zone_location: createForm.zone_location.trim(),
          current_m3: m3,
          density_t_m3: density,
          current_tons: Math.round(m3 * density * 100) / 100,
          max_capacity_tons: Number(createForm.max_capacity_tons) || 10000,
          min_alert_tons: Number(createForm.min_alert_tons) || 1500,
          unit_price_eur: Number(createForm.unit_price_eur) || 12,
          unit_cost_eur: Number(createForm.unit_cost_eur) || 6,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo crear el acopio.');
      setShowCreate(false);
      setCreateForm({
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
      onStatus(`Acopio "${json.code} · ${json.material_name}" dado de alta correctamente.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al crear el acopio.');
    } finally {
      setSaving(false);
    }
  }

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
    <>
      <CollapsibleSection
        title={`Alta y Edición de Acopios y Tarifas (${data.stockpiles.length})`}
        subtitle="Cree nuevos acopios o edite código, material, granulometría, zona, volumen (m³), densidad (t/m³), capacidad máxima, alerta mínima y tarifas"
        icon={<Layers className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        defaultOpen={false}
        headerActions={
          <>
            <div className="relative w-full sm:w-56">
              <Search
                className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar acopio o zona..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-700 bg-slate-800 text-white placeholder-slate-400 rounded-md"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                onError('');
                setShowCreate(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 shadow-xs transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nuevo Acopio</span>
            </button>
          </>
        }
      >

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
                <tr key={s.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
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
      </CollapsibleSection>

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

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h4 className="text-base font-semibold text-slate-900">
                Nuevo Acopio de Árido
              </h4>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Código</label>
                  <input
                    required
                    value={createForm.code}
                    onChange={(e) => setCreateForm({ ...createForm, code: e.target.value })}
                    placeholder="ACP-07"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Granulometría
                  </label>
                  <input
                    required
                    value={createForm.granulometry}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, granulometry: e.target.value })
                    }
                    placeholder="0/20 mm"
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
                  value={createForm.material_name}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, material_name: e.target.value })
                  }
                  placeholder="Grava Silícea 6/12"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ubicación / Parque
                </label>
                <input
                  required
                  value={createForm.zone_location}
                  onChange={(e) =>
                    setCreateForm({ ...createForm, zone_location: e.target.value })
                  }
                  placeholder="Parque Este · Celda 1"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Volumen y Densidad Aparente (cálculo automático en toneladas)
                  </span>
                  <span className="text-xs font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                    = {formatNumber(computedCreateTons, 2)} t
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Volumen Inicial (m³)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={createForm.current_m3}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, current_m3: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Densidad (t/m³)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.5"
                      max="4"
                      required
                      value={createForm.density_t_m3}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, density_t_m3: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Capacidad Máxima (t)
                  </label>
                  <input
                    type="number"
                    value={createForm.max_capacity_tons}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, max_capacity_tons: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Alerta Mínima (t)
                  </label>
                  <input
                    type="number"
                    value={createForm.min_alert_tons}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, min_alert_tons: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    PVP Venta (€/t)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={createForm.unit_price_eur}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, unit_price_eur: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Coste Medio (€/t)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={createForm.unit_cost_eur}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, unit_cost_eur: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Creando...' : 'Crear Acopio'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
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
  const [showCreateUnit, setShowCreateUnit] = useState(false);

  const [newUnitForm, setNewUnitForm] = useState({
    internal_code: '',
    category: 'camion' as FleetCategory,
    brand_model: '',
    license_plate: '',
    vin_chassis: '',
    year: '2024',
    assigned_driver: '',
    quarry_zone: 'Frente Norte',
    status: 'operativo' as FleetStatus,
    current_km: '0',
    current_hours: '0',
    fuel_type: 'Gasóleo B' as FuelType,
    acquisition_date: '2026-12-15',
    image_url: '',
    daily_notes: '',
    contract_provider: '',
    contract_start_date: '2026-12-15',
    contract_end_date: '',
    contract_rate_eur: '',
    contract_billing_unit: 'mes' as ContractBillingUnit,
    includes_driver: false,
    includes_fuel: false,
    includes_repairs: true,
    contract_notes: '',
  });

  const [editUnit, setEditUnit] = useState<FleetUnit | null>(null);
  const [editTask, setEditTask] = useState<MaintenanceTask | null>(null);
  const [editDeadline, setEditDeadline] = useState<ComplianceDeadline | null>(null);
  const [editFuel, setEditFuel] = useState<FuelMileageLog | null>(null);

  function handleNewUnitImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const maxW = 900;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setNewUnitForm((prev) => ({ ...prev, image_url: canvas.toDataURL('image/jpeg', 0.82) }));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateUnit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const isContract =
        newUnitForm.category === 'alquiler' || newUnitForm.category === 'contrata';
      const res = await erpFetch('/api/erp/fleet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          internal_code: newUnitForm.internal_code.trim(),
          category: newUnitForm.category,
          brand_model: newUnitForm.brand_model.trim(),
          license_plate: newUnitForm.license_plate.trim(),
          vin_chassis: newUnitForm.vin_chassis.trim(),
          year: Number(newUnitForm.year) || 2024,
          assigned_driver: newUnitForm.assigned_driver.trim(),
          quarry_zone: newUnitForm.quarry_zone.trim(),
          status: newUnitForm.status,
          current_km: Number(newUnitForm.current_km) || 0,
          current_hours: Number(newUnitForm.current_hours) || 0,
          fuel_type: newUnitForm.fuel_type,
          acquisition_date: newUnitForm.acquisition_date,
          image_url: newUnitForm.image_url.trim(),
          daily_notes: newUnitForm.daily_notes.trim(),
          ...(isContract
            ? {
                contract_provider: newUnitForm.contract_provider.trim(),
                contract_start_date: newUnitForm.contract_start_date,
                contract_end_date: newUnitForm.contract_end_date,
                contract_rate_eur: Number(newUnitForm.contract_rate_eur) || 0,
                contract_billing_unit: newUnitForm.contract_billing_unit,
                includes_driver:
                  newUnitForm.category === 'contrata' ? newUnitForm.includes_driver : false,
                includes_fuel:
                  newUnitForm.category === 'contrata' ? newUnitForm.includes_fuel : false,
                includes_repairs: newUnitForm.includes_repairs,
                contract_notes: newUnitForm.contract_notes.trim(),
              }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo dar de alta la unidad.');
      setShowCreateUnit(false);
      setNewUnitForm({
        internal_code: '',
        category: 'camion',
        brand_model: '',
        license_plate: '',
        vin_chassis: '',
        year: '2024',
        assigned_driver: '',
        quarry_zone: 'Frente Norte',
        status: 'operativo',
        current_km: '0',
        current_hours: '0',
        fuel_type: 'Gasóleo B',
        acquisition_date: '2026-12-15',
        image_url: '',
        daily_notes: '',
        contract_provider: '',
        contract_start_date: '2026-12-15',
        contract_end_date: '',
        contract_rate_eur: '',
        contract_billing_unit: 'mes',
        includes_driver: false,
        includes_fuel: false,
        includes_repairs: true,
        contract_notes: '',
      });
      onStatus(`Unidad "${json.internal_code} · ${json.brand_model}" dada de alta en flota.`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al dar de alta la unidad.');
    } finally {
      setSaving(false);
    }
  }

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
        u.assigned_driver.toLowerCase().includes(q) ||
        (u.contract_provider ?? '').toLowerCase().includes(q),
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
    <>
      <CollapsibleSection
        title="Alta y Edición Completa de Flota, Taller, Plazos y Combustible"
        subtitle="Dé de alta nuevos vehículos y maquinaria o modifique parámetros técnicos, órdenes de mantenimiento, vencimientos ITV/seguros o repostajes"
        icon={<Truck className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        defaultOpen={false}
        headerActions={
          <>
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
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-700 bg-slate-800 text-white placeholder-slate-400 rounded-md"
                />
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                onError('');
                setShowCreateUnit(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 shadow-xs transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Alta Vehículo / Máquina</span>
            </button>
          </>
        }
      >
        {/* Sub-selector tabs */}
        <div className="px-5 py-2.5 bg-slate-900/95 border-b border-slate-800">
          <div className="flex items-center gap-1 p-1 bg-slate-800/80 border border-slate-700 rounded-md overflow-x-auto">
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
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'bg-amber-500 text-slate-950 font-bold shadow-xs' : 'text-slate-300 hover:text-white'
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
                <tr key={u.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
                  <td className="py-2.5 px-4">
                    <div className="font-mono text-xs font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                      <span>{u.internal_code}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold ${
                          u.category === 'alquiler'
                            ? 'bg-sky-100 text-sky-800 border border-sky-200'
                            : u.category === 'contrata'
                              ? 'bg-violet-100 text-violet-800 border border-violet-200'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {FLEET_CATEGORY_LABELS[u.category]}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700 mt-0.5">
                      {u.brand_model} ({u.year})
                    </div>
                    {(u.category === 'alquiler' || u.category === 'contrata') && (
                      <div className="mt-1 text-[11px] text-slate-500 space-y-0.5">
                        {u.contract_provider && (
                          <div className="font-medium text-slate-700 truncate max-w-[260px]">
                            {u.contract_provider}
                            {u.contract_rate_eur && u.contract_rate_eur > 0
                              ? ` · ${formatCurrency(u.contract_rate_eur, 0)} ${CONTRACT_BILLING_LABELS[u.contract_billing_unit ?? 'mes']}`
                              : ''}
                          </div>
                        )}
                        {(u.contract_start_date || u.contract_end_date) && (
                          <div className="font-mono">
                            Período: {formatDateEs(u.contract_start_date)} → {formatDateEs(u.contract_end_date)}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {u.category === 'contrata' && (
                            <>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  u.includes_driver
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {u.includes_driver ? 'Conductor incl.' : 'Sin conductor'}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  u.includes_fuel
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {u.includes_fuel ? 'Combustible incl.' : 'Combustible aparte'}
                              </span>
                            </>
                          )}
                          {u.category === 'alquiler' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-50 text-sky-700 border border-sky-200">
                              Solo vehículo
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              u.includes_repairs
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {u.includes_repairs ? 'Reparaciones incl.' : 'Reparaciones aparte'}
                          </span>
                        </div>
                      </div>
                    )}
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
                  <tr key={t.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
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
                  <tr key={d.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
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
                  <tr key={f.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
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
      </CollapsibleSection>

      {/* MODAL: EDIT FLEET UNIT (ALL 15 FIELDS) */}
      {editUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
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
                    onChange={(e) => {
                      const nextCat = e.target.value as FleetCategory;
                      setEditUnit({
                        ...editUnit,
                        category: nextCat,
                        ...(nextCat === 'alquiler' && editUnit.includes_repairs === undefined
                          ? {
                              includes_driver: false,
                              includes_fuel: false,
                              includes_repairs: true,
                              contract_billing_unit: editUnit.contract_billing_unit ?? 'mes',
                            }
                          : {}),
                        ...(nextCat === 'contrata' && editUnit.includes_driver === undefined
                          ? {
                              includes_driver: true,
                              includes_fuel: true,
                              includes_repairs: true,
                              contract_billing_unit: editUnit.contract_billing_unit ?? 'hora',
                            }
                          : {}),
                      });
                    }}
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

              {(editUnit.category === 'alquiler' || editUnit.category === 'contrata') && (
                <div className="p-4 rounded-lg border border-amber-200 bg-amber-50/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                      {editUnit.category === 'alquiler'
                        ? 'Condiciones del Contrato de Alquiler'
                        : 'Condiciones del Contrato de Contrata'}
                    </h4>
                    <span className="text-[11px] font-medium text-amber-800">
                      Período y conceptos incluidos en precio
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {editUnit.category === 'alquiler'
                          ? 'Empresa Arrendadora'
                          : 'Empresa de Contrata / Subcontrata'}
                      </label>
                      <input
                        value={editUnit.contract_provider ?? ''}
                        onChange={(e) =>
                          setEditUnit({ ...editUnit, contract_provider: e.target.value })
                        }
                        placeholder="Ej. GAM Alquiler Industrial S.A."
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Inicio del Período
                      </label>
                      <input
                        type="date"
                        value={editUnit.contract_start_date ?? ''}
                        onChange={(e) =>
                          setEditUnit({ ...editUnit, contract_start_date: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Fin del Período
                      </label>
                      <input
                        type="date"
                        value={editUnit.contract_end_date ?? ''}
                        onChange={(e) =>
                          setEditUnit({ ...editUnit, contract_end_date: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Precio (€)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editUnit.contract_rate_eur ?? 0}
                          onChange={(e) =>
                            setEditUnit({
                              ...editUnit,
                              contract_rate_eur: Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Unidad
                        </label>
                        <select
                          value={editUnit.contract_billing_unit ?? 'mes'}
                          onChange={(e) =>
                            setEditUnit({
                              ...editUnit,
                              contract_billing_unit: e.target.value as ContractBillingUnit,
                            })
                          }
                          className="w-full px-2 py-2 text-sm border border-slate-200 rounded-md bg-white"
                        >
                          <option value="hora">€/hora</option>
                          <option value="dia">€/día</option>
                          <option value="semana">€/semana</option>
                          <option value="mes">€/mes</option>
                          <option value="total">€ total</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-700 mb-1.5">
                      {editUnit.category === 'alquiler'
                        ? 'Cobertura del alquiler (solo vehículo y reparaciones; conductor y combustible no incluidos):'
                        : 'Coberturas incluidas en el precio del contrato:'}
                    </span>
                    <div
                      className={`grid grid-cols-1 gap-2 ${
                        editUnit.category === 'contrata' ? 'sm:grid-cols-3' : 'sm:grid-cols-1'
                      }`}
                    >
                      {editUnit.category === 'contrata' && (
                        <>
                          <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer hover:border-amber-400">
                            <input
                              type="checkbox"
                              checked={Boolean(editUnit.includes_driver)}
                              onChange={(e) =>
                                setEditUnit({ ...editUnit, includes_driver: e.target.checked })
                              }
                              className="h-4 w-4 accent-amber-600 rounded"
                            />
                            <span className="text-xs font-medium text-slate-800">
                              Conductor incluido
                            </span>
                          </label>
                          <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer hover:border-amber-400">
                            <input
                              type="checkbox"
                              checked={Boolean(editUnit.includes_fuel)}
                              onChange={(e) =>
                                setEditUnit({ ...editUnit, includes_fuel: e.target.checked })
                              }
                              className="h-4 w-4 accent-amber-600 rounded"
                            />
                            <span className="text-xs font-medium text-slate-800">
                              Combustible incluido
                            </span>
                          </label>
                        </>
                      )}
                      <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer hover:border-amber-400">
                        <input
                          type="checkbox"
                          checked={Boolean(editUnit.includes_repairs)}
                          onChange={(e) =>
                            setEditUnit({ ...editUnit, includes_repairs: e.target.checked })
                          }
                          className="h-4 w-4 accent-amber-600 rounded"
                        />
                        <span className="text-xs font-medium text-slate-800">
                          Reparaciones incluidas en el precio
                        </span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Cláusulas / Observaciones del Contrato
                    </label>
                    <textarea
                      rows={2}
                      value={editUnit.contract_notes ?? ''}
                      onChange={(e) =>
                        setEditUnit({ ...editUnit, contract_notes: e.target.value })
                      }
                      placeholder="Ej. Horas mínimas mensuales, franquicia de seguro, condiciones de devolución..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                </div>
              )}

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

      {showCreateUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h4 className="text-base font-semibold text-slate-900">
                Alta en Ficha Unificada de Flota
              </h4>
              <button
                type="button"
                onClick={() => setShowCreateUnit(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUnit} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código Interno
                  </label>
                  <input
                    required
                    value={newUnitForm.internal_code}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, internal_code: e.target.value })
                    }
                    placeholder="CAM-03"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Categoría
                  </label>
                  <select
                    value={newUnitForm.category}
                    onChange={(e) => {
                      const nextCat = e.target.value as FleetCategory;
                      setNewUnitForm((prev) => ({
                        ...prev,
                        category: nextCat,
                        ...(nextCat === 'alquiler'
                          ? {
                              contract_billing_unit: 'mes',
                              includes_driver: false,
                              includes_fuel: false,
                              includes_repairs: true,
                            }
                          : nextCat === 'contrata'
                            ? {
                                contract_billing_unit: 'hora',
                                includes_driver: true,
                                includes_fuel: true,
                                includes_repairs: true,
                              }
                            : {}),
                      }));
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="coche">Coche</option>
                    <option value="furgoneta">Furgoneta</option>
                    <option value="camion">Camión</option>
                    <option value="maquina">Máquina</option>
                    <option value="alquiler">Alquiler (por período)</option>
                    <option value="contrata">Contrata (con condiciones)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Año</label>
                  <input
                    type="number"
                    min="1985"
                    max="2035"
                    value={newUnitForm.year}
                    onChange={(e) => setNewUnitForm({ ...newUnitForm, year: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Marca y Modelo
                </label>
                <input
                  required
                  value={newUnitForm.brand_model}
                  onChange={(e) =>
                    setNewUnitForm({ ...newUnitForm, brand_model: e.target.value })
                  }
                  placeholder="Mercedes-Benz Arocs 4148 Volquete 8x4"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Matrícula / Placa de Obra
                  </label>
                  <input
                    required
                    value={newUnitForm.license_plate}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, license_plate: e.target.value })
                    }
                    placeholder="5510-NRT"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Número de Bastidor (VIN)
                  </label>
                  <input
                    required
                    value={newUnitForm.vin_chassis}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, vin_chassis: e.target.value })
                    }
                    placeholder="WDB9642311L984210"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Conductor / Operador
                  </label>
                  <input
                    value={newUnitForm.assigned_driver}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, assigned_driver: e.target.value })
                    }
                    placeholder="Luis Navarro"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Zona / Frente
                  </label>
                  <input
                    value={newUnitForm.quarry_zone}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, quarry_zone: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Combustible
                  </label>
                  <select
                    value={newUnitForm.fuel_type}
                    onChange={(e) =>
                      setNewUnitForm({
                        ...newUnitForm,
                        fuel_type: e.target.value as FuelType,
                      })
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kilómetros Iniciales
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={newUnitForm.current_km}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, current_km: e.target.value })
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
                    step="0.1"
                    min="0"
                    value={newUnitForm.current_hours}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, current_hours: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de Alta
                  </label>
                  <input
                    type="date"
                    value={newUnitForm.acquisition_date}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, acquisition_date: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Imagen de la Unidad (Subir foto o URL)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={newUnitForm.image_url}
                    onChange={(e) =>
                      setNewUnitForm({ ...newUnitForm, image_url: e.target.value })
                    }
                    placeholder="Opcional: se asignará foto de categoría si se deja vacío"
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Subir foto</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleNewUnitImageUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {(newUnitForm.category === 'alquiler' || newUnitForm.category === 'contrata') && (
                <div className="p-4 rounded-lg border border-amber-200 bg-amber-50/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h5 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                      {newUnitForm.category === 'alquiler'
                        ? 'Condiciones del Contrato de Alquiler'
                        : 'Condiciones del Contrato de Contrata'}
                    </h5>
                    <span className="text-[11px] font-medium text-amber-800">
                      Período y coberturas incluidas
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {newUnitForm.category === 'alquiler'
                          ? 'Empresa Arrendadora'
                          : 'Empresa de Contrata / Subcontrata'}
                      </label>
                      <input
                        required
                        value={newUnitForm.contract_provider}
                        onChange={(e) =>
                          setNewUnitForm({ ...newUnitForm, contract_provider: e.target.value })
                        }
                        placeholder={
                          newUnitForm.category === 'alquiler'
                            ? 'Ej. GAM Alquiler Industrial S.A.'
                            : 'Ej. Movimientos de Tierras Sierra Sur S.L.'
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Inicio del Período
                      </label>
                      <input
                        required
                        type="date"
                        value={newUnitForm.contract_start_date}
                        onChange={(e) =>
                          setNewUnitForm({ ...newUnitForm, contract_start_date: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Fin del Período
                      </label>
                      <input
                        required
                        type="date"
                        value={newUnitForm.contract_end_date}
                        onChange={(e) =>
                          setNewUnitForm({ ...newUnitForm, contract_end_date: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Precio (€)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={newUnitForm.contract_rate_eur}
                          onChange={(e) =>
                            setNewUnitForm({ ...newUnitForm, contract_rate_eur: e.target.value })
                          }
                          placeholder={newUnitForm.category === 'contrata' ? '92' : '4500'}
                          className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Unidad
                        </label>
                        <select
                          value={newUnitForm.contract_billing_unit}
                          onChange={(e) =>
                            setNewUnitForm({
                              ...newUnitForm,
                              contract_billing_unit: e.target.value as ContractBillingUnit,
                            })
                          }
                          className="w-full px-2 py-2 text-sm border border-slate-200 rounded-md bg-white"
                        >
                          <option value="hora">€/hora</option>
                          <option value="dia">€/día</option>
                          <option value="semana">€/semana</option>
                          <option value="mes">€/mes</option>
                          <option value="total">€ total</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-700 mb-1.5">
                      {newUnitForm.category === 'alquiler'
                        ? 'Cobertura del alquiler (solo vehículo y reparaciones; conductor y combustible no incluidos):'
                        : 'Coberturas incluidas en el precio del contrato:'}
                    </span>
                    <div
                      className={`grid grid-cols-1 gap-2 ${
                        newUnitForm.category === 'contrata' ? 'sm:grid-cols-3' : 'sm:grid-cols-1'
                      }`}
                    >
                      {newUnitForm.category === 'contrata' && (
                        <>
                          <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer hover:border-amber-400">
                            <input
                              type="checkbox"
                              checked={newUnitForm.includes_driver}
                              onChange={(e) =>
                                setNewUnitForm({ ...newUnitForm, includes_driver: e.target.checked })
                              }
                              className="h-4 w-4 accent-amber-600 rounded"
                            />
                            <span className="text-xs font-medium text-slate-800">
                              Conductor incluido
                            </span>
                          </label>
                          <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer hover:border-amber-400">
                            <input
                              type="checkbox"
                              checked={newUnitForm.includes_fuel}
                              onChange={(e) =>
                                setNewUnitForm({ ...newUnitForm, includes_fuel: e.target.checked })
                              }
                              className="h-4 w-4 accent-amber-600 rounded"
                            />
                            <span className="text-xs font-medium text-slate-800">
                              Combustible incluido
                            </span>
                          </label>
                        </>
                      )}
                      <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer hover:border-amber-400">
                        <input
                          type="checkbox"
                          checked={newUnitForm.includes_repairs}
                          onChange={(e) =>
                            setNewUnitForm({ ...newUnitForm, includes_repairs: e.target.checked })
                          }
                          className="h-4 w-4 accent-amber-600 rounded"
                        />
                        <span className="text-xs font-medium text-slate-800">
                          Reparaciones incluidas en el precio
                        </span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Cláusulas / Observaciones del Contrato
                    </label>
                    <textarea
                      rows={2}
                      value={newUnitForm.contract_notes}
                      onChange={(e) =>
                        setNewUnitForm({ ...newUnitForm, contract_notes: e.target.value })
                      }
                      placeholder="Indique condiciones de horas mínimas, franquicia o reparto de gastos"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Datos de Control Diario
                </label>
                <textarea
                  rows={2}
                  value={newUnitForm.daily_notes}
                  onChange={(e) =>
                    setNewUnitForm({ ...newUnitForm, daily_notes: e.target.value })
                  }
                  placeholder="Equipamiento, tarjeta de repostaje asignada o notas operativas"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateUnit(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Registrando...' : 'Dar de Alta Unidad'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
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
  const [workerFilter, setWorkerFilter] = useState<string[]>([]);
  const [editing, setEditing] = useState<(AttendanceLog & { manual_worked_hours: string }) | null>(
    null,
  );
  const [saving, setSaving] = useState(false);

  const workerMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const w of data.workers) m.set(w.id, `${w.full_name} (${w.employee_code})`);
    return m;
  }, [data.workers]);

  const workerOptions = useMemo(
    () =>
      data.workers.map((w) => ({
        value: String(w.id),
        label: `${w.full_name} (${w.employee_code})`,
        sublabel: w.work_center,
      })),
    [data.workers],
  );

  const filtered = useMemo(() => {
    if (workerFilter.length === 0) return data.attendanceLogs;
    return data.attendanceLogs.filter((l) => workerFilter.includes(String(l.worker_id)));
  }, [data.attendanceLogs, workerFilter]);

  async function handleDownloadAdminAttendancePdf() {
    const sumHours = filtered.reduce((a, l) => a + l.worked_hours, 0);
    const sumExtra = filtered.reduce((a, l) => a + l.overtime_hours, 0);
    const selectedLabels = workerFilter
      .map((id) => workerMap.get(Number(id)) ?? id)
      .join(', ');

    await downloadErpPdfReport({
      settings: data.settings,
      title: 'Listado Administrativo de Fichajes y Jornadas',
      subtitle: 'Histórico completo de control horario desde Administración',
      fileName: 'informe_admin_fichajes',
      orientation: 'landscape',
      filters: [{ label: 'Trabajadores', value: selectedLabels }],
      stats: [
        { label: 'Registros', value: String(filtered.length) },
        { label: 'Horas Trabajadas', value: `${formatNumber(sumHours, 2)} h` },
        { label: 'Horas Extra', value: `+${formatNumber(sumExtra, 2)} h` },
      ],
      columns: [
        { header: 'Fecha', width: 22 },
        { header: 'Trabajador' },
        { header: 'Centro · Puesto' },
        { header: 'Zona / Equipo' },
        { header: 'Horario', align: 'right', width: 26 },
        { header: 'Horas', align: 'right', width: 22 },
        { header: 'Estado', width: 22 },
      ],
      rows: filtered.map((l) => [
        formatDateEs(l.work_date),
        workerMap.get(l.worker_id) ?? `Trabajador #${l.worker_id}`,
        `${l.work_center} · ${getWorkerRoleLabel(l.role_performed, data.settings.general.worker_roles)}`,
        `${l.work_zone || 'Sin zona'}${l.used_equipment ? ` · ${l.used_equipment}` : ''}`,
        `${l.clock_in} - ${l.clock_out || 'Abierto'}`,
        `${l.worked_hours.toFixed(2)} h${l.overtime_hours > 0 ? ` (+${l.overtime_hours.toFixed(1)})` : ''}`,
        ATTENDANCE_STATUS_LABELS[l.status],
      ]),
      totalsRow: [
        `TOTAL (${filtered.length})`,
        '',
        '',
        '',
        '',
        `${formatNumber(sumHours, 2)} h`,
        '',
      ],
    });
  }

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
          break_minutes: 0,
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
    <>
      <CollapsibleSection
        title={`Edición de Registros de Fichajes y Jornadas (${data.attendanceLogs.length})`}
        subtitle="Corrija horarios de entrada/salida, horas computadas, centro, zona, puesto, equipos utilizados o incidencias"
        icon={<ClipboardClock className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        defaultOpen={false}
        headerActions={
          <>
            <MultiSelectFilter
              options={workerOptions}
              selected={workerFilter}
              onChange={setWorkerFilter}
              allLabel="Todos los trabajadores"
              ariaLabel="Filtrar fichajes por trabajadores"
              theme="dark"
              align="right"
              className="w-64"
            />
            <PdfExportButton
              onExport={handleDownloadAdminAttendancePdf}
              label="Descargar PDF"
              theme="dark"
            />
          </>
        }
      >

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4">Fecha · Trabajador</th>
              <th className="py-2.5 px-4">Centro · Zona · Puesto</th>
              <th className="py-2.5 px-4">Horario</th>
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
      </CollapsibleSection>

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
    </>
  );
}
