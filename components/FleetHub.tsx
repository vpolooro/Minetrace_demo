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
      <div className="bg-slate-900 border-l-4 border-amber-500 border border-slate-800 rounded-lg px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-white">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Truck className="h-5 w-5 text-amber-400" aria-hidden="true" />
            <span>Gestión Integral de Flotas de Vehículos y Máquinas</span>
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Ficha unificada por matrícula y bastidor, mantenimientos, plazos legales y comparativa de consumos
          </p>
        </div>
        <div
          className="inline-flex items-center gap-1.5 p-1 bg-slate-800/80 border border-slate-700 rounded-md overflow-x-auto self-start md:self-auto"
          role="tablist"
          aria-label="Submódulos de flota"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'unidades'}
            onClick={() => onSubTabChange('unidades')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'unidades'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-300 hover:text-white'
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
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'mantenimiento'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-300 hover:text-white'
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
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'consumos'
                ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                : 'text-slate-300 hover:text-white'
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
