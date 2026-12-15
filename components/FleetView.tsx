'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  Plus,
  Search,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import type {
  ErpSnapshot,
  FleetCategory,
  FleetStatus,
  FleetUnit,
  FuelType,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import {
  CATEGORY_LABELS,
  formatCurrency,
  formatNumber,
  getDeadlineSeverity,
} from '@/lib/format';
import { FleetStatusText, VehiclePhoto } from './StatusIndicator';

export function FleetView({
  data,
  onSelectUnit,
  onRefresh,
}: {
  data: ErpSnapshot;
  onSelectUnit: (unit: FleetUnit) => void;
  onRefresh: () => Promise<void>;
}) {
  const [categoryFilter, setCategoryFilter] = useState<'todas' | FleetCategory>('todas');
  const [search, setSearch] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [form, setForm] = useState({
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
  });

  const filteredUnits = data.fleetUnits.filter((u) => {
    if (categoryFilter !== 'todas' && u.category !== categoryFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.internal_code.toLowerCase().includes(q) ||
      u.brand_model.toLowerCase().includes(q) ||
      u.license_plate.toLowerCase().includes(q) ||
      u.vin_chassis.toLowerCase().includes(q) ||
      u.assigned_driver.toLowerCase().includes(q)
    );
  });

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 900;
        const scale = Math.min(1, maxW / img.width);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          setForm((prev) => ({
            ...prev,
            image_url: canvas.toDataURL('image/jpeg', 0.82),
          }));
        }
      };
      if (typeof reader.result === 'string') img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateUnit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/fleet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al registrar unidad');
      setShowNewModal(false);
      setForm({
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
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {(
              [
                { id: 'todas', label: `Todas (${data.fleetUnits.length})` },
                { id: 'coche', label: 'Coches' },
                { id: 'furgoneta', label: 'Furgonetas' },
                { id: 'camion', label: 'Camiones' },
                { id: 'maquina', label: 'Máquinas' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === cat.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 max-w-sm">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar matrícula, bastidor (VIN), modelo..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setErrorMsg('');
            setShowNewModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto shadow-xs"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Alta Vehículo / Máquina</span>
        </button>
      </div>

      {/* Unified Fleet Cards Header */}
      <div className="bg-slate-900 border-l-4 border-amber-500 border border-slate-800 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Truck className="h-5 w-5 text-amber-400" aria-hidden="true" />
            <span>Parque de Vehículos y Maquinaria Móvil</span>
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Ficha técnica por matrícula, bastidor, conductor asignado, zona y estado de operatividad
          </p>
        </div>
        <div className="text-xs font-mono font-medium text-slate-200 bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-md self-start sm:self-auto">
          {filteredUnits.length} unidades listadas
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
                      <span className="font-mono font-medium text-slate-700">
                        {unit.internal_code} · {CATEGORY_LABELS[unit.category]}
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

      {/* Modal: Create Fleet Unit */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Alta en Ficha Unificada de Flota
              </h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUnit} className="mt-4 space-y-3.5">
              {errorMsg && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código Interno
                  </label>
                  <input
                    required
                    value={form.internal_code}
                    onChange={(e) => setForm({ ...form, internal_code: e.target.value })}
                    placeholder="CAM-03"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Categoría
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value as FleetCategory })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="coche">Coche</option>
                    <option value="furgoneta">Furgoneta</option>
                    <option value="camion">Camión</option>
                    <option value="maquina">Máquina</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Año</label>
                  <input
                    type="number"
                    min="1985"
                    max="2035"
                    value={form.year}
                    onChange={(e) => setForm({ ...form, year: e.target.value })}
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
                  value={form.brand_model}
                  onChange={(e) => setForm({ ...form, brand_model: e.target.value })}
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
                    value={form.license_plate}
                    onChange={(e) => setForm({ ...form, license_plate: e.target.value })}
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
                    value={form.vin_chassis}
                    onChange={(e) => setForm({ ...form, vin_chassis: e.target.value })}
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
                    value={form.assigned_driver}
                    onChange={(e) => setForm({ ...form, assigned_driver: e.target.value })}
                    placeholder="Luis Navarro"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Zona / Frente
                  </label>
                  <input
                    value={form.quarry_zone}
                    onChange={(e) => setForm({ ...form, quarry_zone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Combustible
                  </label>
                  <select
                    value={form.fuel_type}
                    onChange={(e) =>
                      setForm({ ...form, fuel_type: e.target.value as FuelType })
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
                    value={form.current_km}
                    onChange={(e) => setForm({ ...form, current_km: e.target.value })}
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
                    value={form.current_hours}
                    onChange={(e) => setForm({ ...form, current_hours: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de Alta
                  </label>
                  <input
                    type="date"
                    value={form.acquisition_date}
                    onChange={(e) => setForm({ ...form, acquisition_date: e.target.value })}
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
                    value={form.image_url}
                    onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                    placeholder="Opcional: se asignará foto de categoría si se deja vacío"
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Subir foto</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Datos de Control Diario
                </label>
                <textarea
                  rows={2}
                  value={form.daily_notes}
                  onChange={(e) => setForm({ ...form, daily_notes: e.target.value })}
                  placeholder="Equipamiento, tarjeta de repostaje asignada o notas operativas"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Registrando...' : 'Dar de Alta Unidad'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
