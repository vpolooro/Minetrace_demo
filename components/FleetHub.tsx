'use client';

import { Fuel, Truck, Wrench } from 'lucide-react';
import type { ErpSnapshot, FleetUnit, ModulePermissions } from '@/lib/types';
import { canViewSection } from '@/lib/permissions';
import { FleetView } from './FleetView';
import { MaintenanceView } from './MaintenanceView';
import { FuelComparisonView } from './FuelComparisonView';
import { WorkZonesRowMatrix } from './ZoneStripMatrix';
import type { NavTab } from './OverviewView';

export type FleetSubTab = 'unidades' | 'mantenimiento' | 'consumos';

export function FleetHub({
  data,
  subTab,
  onSubTabChange,
  onSelectUnit,
  onRefresh,
  permissions = { read: true, create: true, modify: true },
  onNavigate,
}: {
  data: ErpSnapshot;
  subTab: FleetSubTab;
  onSubTabChange: (tab: FleetSubTab) => void;
  onSelectUnit: (unit: FleetUnit) => void;
  onRefresh: () => Promise<void>;
  permissions?: ModulePermissions;
  onNavigate?: (tab: NavTab, subTab?: string) => void;
}) {
  const showZonesMatrix = canViewSection(permissions, 'zonas_matriz');
  const showUnidades = canViewSection(permissions, 'unidades');
  const showMantenimiento = canViewSection(permissions, 'mantenimiento');
  const showConsumos = canViewSection(permissions, 'consumos');

  const visibleSubTabs: FleetSubTab[] = [
    ...(showUnidades ? (['unidades'] as const) : []),
    ...(showMantenimiento ? (['mantenimiento'] as const) : []),
    ...(showConsumos ? (['consumos'] as const) : []),
  ];

  const effectiveSubTab: FleetSubTab | null = visibleSubTabs.includes(subTab)
    ? subTab
    : (visibleSubTabs[0] ?? null);

  const hasAnyVisibleSection = showZonesMatrix || visibleSubTabs.length > 0;

  return (
    <div className="space-y-5">
      {!hasAnyVisibleSection && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          No hay secciones visibles habilitadas para tu perfil en Flotas de Vehículos.
        </div>
      )}

      {/* Primera sección: Matriz de 1 fila con zonas de trabajo en zoom y globos */}
      {showZonesMatrix && (
        <WorkZonesRowMatrix
          data={data}
          onOpenZoneMap={onNavigate ? () => onNavigate('presencia', 'plano') : undefined}
        />
      )}

      {/* Sub-navigation bar */}
      {visibleSubTabs.length > 0 && (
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
            {showUnidades && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveSubTab === 'unidades'}
                onClick={() => onSubTabChange('unidades')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  effectiveSubTab === 'unidades'
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Vehículos y Máquinas</span>
              </button>
            )}
            {showMantenimiento && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveSubTab === 'mantenimiento'}
                onClick={() => onSubTabChange('mantenimiento')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  effectiveSubTab === 'mantenimiento'
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mantenimiento y Plazos</span>
              </button>
            )}
            {showConsumos && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveSubTab === 'consumos'}
                onClick={() => onSubTabChange('consumos')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  effectiveSubTab === 'consumos'
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Fuel className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Consumos y Comparativa</span>
              </button>
            )}
          </div>
        </div>
      )}

      {effectiveSubTab === 'unidades' && (
        <FleetView
          data={data}
          onSelectUnit={onSelectUnit}
          onRefresh={onRefresh}
        />
      )}
      {effectiveSubTab === 'mantenimiento' && (
        <MaintenanceView
          data={data}
          onRefresh={onRefresh}
          permissions={permissions}
        />
      )}
      {effectiveSubTab === 'consumos' && (
        <FuelComparisonView
          data={data}
          onSelectUnit={onSelectUnit}
          onRefresh={onRefresh}
          permissions={permissions}
        />
      )}
    </div>
  );
}
