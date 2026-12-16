'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Fuel,
  Save,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ContractBillingUnit,
  ErpSnapshot,
  FleetStatus,
  FleetUnit,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import {
  CATEGORY_LABELS,
  CONTRACT_BILLING_LABELS,
  formatCurrency,
  formatDateEs,
  formatNumber,
  getDeadlineSeverity,
} from '@/lib/format';
import {
  FleetStatusText,
  MaintenanceStatusText,
  VehiclePhoto,
} from './StatusIndicator';

type DrawerTab = 'diario' | 'mantenimiento' | 'consumos' | 'plazos';

export function FleetUnitDrawer({
  unit,
  data,
  onClose,
  onRefresh,
  canModify = true,
}: {
  unit: FleetUnit;
  data: ErpSnapshot;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  canModify?: boolean;
}) {
  const [tab, setTab] = useState<DrawerTab>('diario');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  const isContractUnit = unit.category === 'alquiler' || unit.category === 'contrata';

  const [dailyForm, setDailyForm] = useState({
    assigned_driver: unit.assigned_driver,
    quarry_zone: unit.quarry_zone,
    status: unit.status,
    current_km: String(unit.current_km),
    current_hours: String(unit.current_hours),
    daily_notes: unit.daily_notes,
    image_url: unit.image_url,
    contract_provider: unit.contract_provider ?? '',
    contract_start_date: unit.contract_start_date ?? '',
    contract_end_date: unit.contract_end_date ?? '',
    contract_rate_eur: String(unit.contract_rate_eur ?? ''),
    contract_billing_unit: (unit.contract_billing_unit ??
      (unit.category === 'contrata' ? 'hora' : 'mes')) as ContractBillingUnit,
    includes_driver: Boolean(unit.includes_driver),
    includes_fuel: Boolean(unit.includes_fuel),
    includes_repairs: Boolean(unit.includes_repairs),
    contract_notes: unit.contract_notes ?? '',
  });

  const unitMaint = data.maintenanceTasks.filter((t) => t.unit_id === unit.id);
  const unitFuel = data.fuelMileageLogs.filter((f) => f.unit_id === unit.id);
  const unitDeadlines = data.complianceDeadlines.filter((d) => d.unit_id === unit.id);

  const totalMaintCost = unitMaint.reduce(
    (acc, t) => acc + t.parts_cost_eur + t.labor_cost_eur,
    0,
  );
  const totalFuelCost = unitFuel.reduce(
    (acc, f) => acc + f.total_fuel_cost_eur + f.other_expense_eur,
    0,
  );
  const totalDeadlineCost = unitDeadlines.reduce(
    (acc, d) => acc + d.annual_cost_eur,
    0,
  );

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) return;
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
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          setDailyForm((prev) => ({ ...prev, image_url: dataUrl }));
        }
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveDaily(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage('');
    try {
      const res = await erpFetch('/api/erp/fleet', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: unit.id,
          assigned_driver: dailyForm.assigned_driver,
          quarry_zone: dailyForm.quarry_zone,
          status: dailyForm.status,
          current_km: Number(dailyForm.current_km),
          current_hours: Number(dailyForm.current_hours),
          daily_notes: dailyForm.daily_notes,
          image_url: dailyForm.image_url,
          ...(isContractUnit
            ? {
                contract_provider: dailyForm.contract_provider,
                contract_start_date: dailyForm.contract_start_date,
                contract_end_date: dailyForm.contract_end_date,
                contract_rate_eur: Number(dailyForm.contract_rate_eur) || 0,
                contract_billing_unit: dailyForm.contract_billing_unit,
                includes_driver:
                  unit.category === 'contrata' ? dailyForm.includes_driver : false,
                includes_fuel:
                  unit.category === 'contrata' ? dailyForm.includes_fuel : false,
                includes_repairs: dailyForm.includes_repairs,
                contract_notes: dailyForm.contract_notes,
              }
            : {}),
        }),
      });
      if (!res.ok) throw new Error('Error al guardar cambios');
      setSaveMessage('Ficha actualizada correctamente.');
      await onRefresh();
    } catch {
      setSaveMessage('No se pudieron guardar los cambios.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end">
      <div className="bg-white w-full max-w-3xl h-full overflow-y-auto border-l border-slate-200 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 px-6 py-4 flex items-start justify-between gap-4 text-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 font-mono">
              <span className="font-semibold text-amber-400">{unit.internal_code}</span>
              <span aria-hidden="true">·</span>
              <span>{CATEGORY_LABELS[unit.category]}</span>
              <span aria-hidden="true">·</span>
              <span>Matrícula {unit.license_plate}</span>
              <span aria-hidden="true">·</span>
              <span>Bastidor {unit.vin_chassis}</span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-white truncate">
              {unit.brand_model}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white bg-slate-800 border border-slate-700 rounded-md"
            aria-label="Cerrar ficha"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary Strip */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          <div className="sm:col-span-4 overflow-hidden rounded-md border border-slate-200">
            <VehiclePhoto
              src={dailyForm.image_url || unit.image_url}
              alt={unit.brand_model}
              category={unit.category}
              code={unit.internal_code}
              className="h-32 w-full"
            />
          </div>
          <div className="sm:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-slate-500 block">Estado actual</span>
              <div className="mt-1">
                <FleetStatusText status={unit.status} />
              </div>
            </div>
            <div>
              <span className="text-slate-500 block">Odómetro / Horas</span>
              <span className="mt-1 block font-mono font-semibold text-slate-900 tabular-nums">
                {formatNumber(unit.current_km, 0)} km · {formatNumber(unit.current_hours, 1)} h
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Año / Alta</span>
              <span className="mt-1 block font-mono text-slate-800 tabular-nums">
                {unit.year} · {formatDateEs(unit.acquisition_date)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Coste Mantenimiento</span>
              <span className="mt-1 block font-mono font-semibold text-slate-900 tabular-nums">
                {formatCurrency(totalMaintCost, 0)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Coste Combustible</span>
              <span className="mt-1 block font-mono font-semibold text-slate-900 tabular-nums">
                {formatCurrency(totalFuelCost, 0)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Seguros / ITV / Tasas</span>
              <span className="mt-1 block font-mono font-semibold text-slate-900 tabular-nums">
                {formatCurrency(totalDeadlineCost, 0)}
              </span>
            </div>
          </div>
        </div>

        {isContractUnit && (
          <div
            className={`px-6 py-3 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
              unit.category === 'alquiler'
                ? 'bg-sky-50 border-sky-200 text-sky-950'
                : 'bg-violet-50 border-violet-200 text-violet-950'
            }`}
          >
            <div className="space-y-0.5">
              <div className="font-semibold">
                {unit.category === 'alquiler' ? 'Alquiler' : 'Contrata'}:{' '}
                {unit.contract_provider || 'Proveedor sin especificar'}
                {unit.contract_rate_eur && unit.contract_rate_eur > 0
                  ? ` · ${formatCurrency(unit.contract_rate_eur, 0)} ${CONTRACT_BILLING_LABELS[unit.contract_billing_unit ?? 'mes']}`
                  : ''}
              </div>
              <div className="font-mono text-[11px] opacity-80">
                Período: {formatDateEs(unit.contract_start_date)} → {formatDateEs(unit.contract_end_date)}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
              {unit.category === 'contrata' && (
                <>
                  <span
                    className={`px-2 py-0.5 rounded ${
                      unit.includes_driver
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-white/80 text-slate-600 border border-slate-200'
                    }`}
                  >
                    Conductor: {unit.includes_driver ? 'Incluido' : 'No incluido'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded ${
                      unit.includes_fuel
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-white/80 text-slate-600 border border-slate-200'
                    }`}
                  >
                    Combustible: {unit.includes_fuel ? 'Incluido' : 'Aparte'}
                  </span>
                </>
              )}
              {unit.category === 'alquiler' && (
                <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800">
                  Solo vehículo (sin conductor ni combustible)
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded ${
                  unit.includes_repairs
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-white/80 text-slate-600 border border-slate-200'
                }`}
              >
                Reparaciones: {unit.includes_repairs ? 'Incluidas' : 'Aparte'}
              </span>
            </div>
          </div>
        )}

        {/* Sub-Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'diario', label: 'Control Diario e Imagen' },
              { id: 'mantenimiento', label: `Revisiones y Averías (${unitMaint.length})` },
              { id: 'consumos', label: `Consumos y Km (${unitFuel.length})` },
              { id: 'plazos', label: `ITV, Seguros y Plazos (${unitDeadlines.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'border-amber-600 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="p-6 flex-1">
          {tab === 'diario' && (
            <form onSubmit={handleSaveDaily} className="space-y-4">
              {saveMessage && (
                <div className="p-2.5 text-xs bg-emerald-50 text-emerald-800 border border-emerald-200 rounded">
                  {saveMessage}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Conductor / Operador Asignado
                  </label>
                  <input
                    value={dailyForm.assigned_driver}
                    onChange={(e) =>
                      setDailyForm({ ...dailyForm, assigned_driver: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estado Operativo
                  </label>
                  <select
                    value={dailyForm.status}
                    onChange={(e) =>
                      setDailyForm({ ...dailyForm, status: e.target.value as FleetStatus })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="operativo">Operativo</option>
                    <option value="mantenimiento">En mantenimiento</option>
                    <option value="averia">Avería</option>
                    <option value="baja">Baja</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Zona / Frente Asignado
                  </label>
                  <input
                    value={dailyForm.quarry_zone}
                    onChange={(e) =>
                      setDailyForm({ ...dailyForm, quarry_zone: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kilometraje Actual (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={dailyForm.current_km}
                    onChange={(e) =>
                      setDailyForm({ ...dailyForm, current_km: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horómetro Motor (h)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={dailyForm.current_hours}
                    onChange={(e) =>
                      setDailyForm({ ...dailyForm, current_hours: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Fotografía del Vehículo / Máquina (URL o archivo local)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={dailyForm.image_url}
                    onChange={(e) =>
                      setDailyForm({ ...dailyForm, image_url: e.target.value })
                    }
                    placeholder="/images/fleet/dump_truck.jpg o https://..."
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-md font-mono text-xs"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap shadow-xs">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Subir imagen</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {isContractUnit && (
                <div className="p-4 rounded-lg border border-amber-200 bg-amber-50/50 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                    {unit.category === 'alquiler'
                      ? 'Condiciones del Contrato de Alquiler'
                      : 'Condiciones del Contrato de Contrata'}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {unit.category === 'alquiler'
                          ? 'Empresa Arrendadora'
                          : 'Empresa de Contrata'}
                      </label>
                      <input
                        value={dailyForm.contract_provider}
                        onChange={(e) =>
                          setDailyForm({ ...dailyForm, contract_provider: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Inicio Período
                      </label>
                      <input
                        type="date"
                        value={dailyForm.contract_start_date}
                        onChange={(e) =>
                          setDailyForm({ ...dailyForm, contract_start_date: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Fin Período
                      </label>
                      <input
                        type="date"
                        value={dailyForm.contract_end_date}
                        onChange={(e) =>
                          setDailyForm({ ...dailyForm, contract_end_date: e.target.value })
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
                          value={dailyForm.contract_rate_eur}
                          onChange={(e) =>
                            setDailyForm({ ...dailyForm, contract_rate_eur: e.target.value })
                          }
                          className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md font-mono bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Unidad
                        </label>
                        <select
                          value={dailyForm.contract_billing_unit}
                          onChange={(e) =>
                            setDailyForm({
                              ...dailyForm,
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
                      {unit.category === 'alquiler'
                        ? 'Cobertura del alquiler (solo vehículo y reparaciones; conductor y combustible no incluidos):'
                        : 'Coberturas incluidas en el precio del contrato:'}
                    </span>
                    <div
                      className={`grid grid-cols-1 gap-2 ${
                        unit.category === 'contrata' ? 'sm:grid-cols-3' : 'sm:grid-cols-1'
                      }`}
                    >
                      {unit.category === 'contrata' && (
                        <>
                          <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer">
                            <input
                              type="checkbox"
                              checked={dailyForm.includes_driver}
                              onChange={(e) =>
                                setDailyForm({ ...dailyForm, includes_driver: e.target.checked })
                              }
                              className="h-4 w-4 accent-amber-600 rounded"
                            />
                            <span className="text-xs font-medium text-slate-800">
                              Conductor incluido
                            </span>
                          </label>
                          <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer">
                            <input
                              type="checkbox"
                              checked={dailyForm.includes_fuel}
                              onChange={(e) =>
                                setDailyForm({ ...dailyForm, includes_fuel: e.target.checked })
                              }
                              className="h-4 w-4 accent-amber-600 rounded"
                            />
                            <span className="text-xs font-medium text-slate-800">
                              Combustible incluido
                            </span>
                          </label>
                        </>
                      )}
                      <label className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 bg-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dailyForm.includes_repairs}
                          onChange={(e) =>
                            setDailyForm({ ...dailyForm, includes_repairs: e.target.checked })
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
                      value={dailyForm.contract_notes}
                      onChange={(e) =>
                        setDailyForm({ ...dailyForm, contract_notes: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notas de Control Diario / Chequeo Pre-Turno
                </label>
                <textarea
                  rows={3}
                  value={dailyForm.daily_notes}
                  onChange={(e) =>
                    setDailyForm({ ...dailyForm, daily_notes: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              {canModify ? (
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 disabled:opacity-60 shadow-xs"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{saving ? 'Guardando...' : 'Guardar Ficha Diaria'}</span>
                  </button>
                </div>
              ) : (
                <div className="p-2.5 text-xs text-slate-600 bg-slate-100 border border-slate-200 rounded-md">
                  Tu rol actual tiene acceso de solo lectura en el apartado de Flota.
                </div>
              )}
            </form>
          )}

          {tab === 'mantenimiento' && (
            <div className="space-y-3">
              {unitMaint.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No hay revisiones ni averías registradas para esta unidad.
                </p>
              ) : (
                unitMaint.map((task) => (
                  <div
                    key={task.id}
                    className="border border-slate-200 rounded-lg p-4 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <Wrench className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        <span className="uppercase font-medium text-slate-700">
                          {task.task_type}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Prog: {formatDateEs(task.scheduled_date)}
                        </span>
                        {task.completed_date && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              Fin: {formatDateEs(task.completed_date)}
                            </span>
                          </>
                        )}
                      </div>
                      <MaintenanceStatusText status={task.status} />
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900">{task.title}</h4>
                    <p className="text-xs text-slate-600">{task.description}</p>
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 border-t border-slate-100">
                      <span>Taller: {task.workshop_provider}</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        Repuestos {formatCurrency(task.parts_cost_eur, 0)} + Mano obra{' '}
                        {formatCurrency(task.labor_cost_eur, 0)} ={' '}
                        {formatCurrency(task.parts_cost_eur + task.labor_cost_eur, 0)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'consumos' && (
            <div className="space-y-3">
              {unitFuel.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No existen registros de combustible ni kilometraje para esta unidad.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <th className="py-2 px-3">Fecha</th>
                        <th className="py-2 px-3">Conductor</th>
                        <th className="py-2 px-3 text-right">Km / Horas</th>
                        <th className="py-2 px-3 text-right">Litros</th>
                        <th className="py-2 px-3 text-right">Combustible</th>
                        <th className="py-2 px-3 text-right">Otros Gastos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {unitFuel.map((log) => (
                        <tr key={log.id} className="odd:bg-white even:bg-amber-50/60 hover:bg-amber-100/40 transition-colors">
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                            {formatDateEs(log.log_date)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            <div>{log.driver_name}</div>
                            {log.notes && <div className="text-slate-400">{log.notes}</div>}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            +{formatNumber(log.km_traveled, 0)} km · +{formatNumber(log.hours_worked, 1)} h
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                            {formatNumber(log.fuel_liters, 1)} L
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                            {formatCurrency(log.total_fuel_cost_eur, 2)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatCurrency(log.other_expense_eur, 2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'plazos' && (
            <div className="space-y-3">
              {unitDeadlines.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No hay vencimientos configurados (ITV, seguro, tarjetas) para esta unidad.
                </p>
              ) : (
                unitDeadlines.map((dl) => {
                  const sev = getDeadlineSeverity(dl);
                  return (
                    <div
                      key={dl.id}
                      className="border border-slate-200 rounded-lg p-4 flex items-start justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <CalendarClock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          <span className="font-semibold text-slate-900">{dl.deadline_type}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{dl.reference_number}</span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          {dl.issuer} · Vence el {formatDateEs(dl.due_date)} (aviso {dl.alert_days_before} días antes)
                        </p>
                        {dl.notes && <p className="text-xs text-slate-500 mt-1">{dl.notes}</p>}
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            sev.level === 'vencido'
                              ? 'text-red-700'
                              : sev.level === 'proximo'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {sev.level === 'vigente' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{sev.label}</span>
                        </span>
                        <div className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
                          {formatCurrency(dl.annual_cost_eur, 0)} / año
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
