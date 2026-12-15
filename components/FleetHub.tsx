'use client';

import { Fuel, Truck, Wrench } from 'lucide-react';
import type { ErpSnapshot, FleetUnit } from '@/lib/types';
import { FleetView } from './FleetView';
import { MaintenanceView } from './MaintenanceView';
import { FuelComparisonView } from './FuelComparisonView';

export type FleetSubTab = 'unidades' | 'mantenimiento' | 'consumos';

export function FleetHub({
  data,
  subTab,
  onSubTabChange,
  onSelectUnit,
  onRefresh,
}: {
  data: ErpSnapshot;
  subTab: FleetSubTab;
  onSubTabChange: (tab: FleetSubTab) => void;
  onSelectUnit: (unit: FleetUnit) => void;
  onRefresh: () => Promise<void>;
}) {
  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Gestión Integral de Flotas de Vehículos y Máquinas
          </h2>
          <p className="text-xs text-slate-500">
            Ficha unificada por matrícula y bastidor, mantenimientos, plazos legales y comparativa de consumos
          </p>
        </div>
        <div
          className="inline-flex items-center gap-1.5 p-1 bg-slate-100 rounded-md overflow-x-auto self-start md:self-auto"
          role="tablist"
          aria-label="Submódulos de flota"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'unidades'}
            onClick={() => onSubTabChange('unidades')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'unidades'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Vehículos y Máquinas</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'mantenimiento'}
            onClick={() => onSubTabChange('mantenimiento')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'mantenimiento'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mantenimiento y Plazos</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'consumos'}
            onClick={() => onSubTabChange('consumos')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'consumos'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Fuel className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Consumos y Comparativa</span>
          </button>
        </div>
      </div>

      {subTab === 'unidades' && (
        <FleetView
          data={data}
          onSelectUnit={onSelectUnit}
          onRefresh={onRefresh}
        />
      )}
      {subTab === 'mantenimiento' && (
        <MaintenanceView data={data} onRefresh={onRefresh} />
      )}
      {subTab === 'consumos' && (
        <FuelComparisonView
          data={data}
          onSelectUnit={onSelectUnit}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
}
