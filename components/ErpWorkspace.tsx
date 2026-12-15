'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ClipboardClock,
  Download,
  Factory,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Shield,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import type { AuthUserSession, ErpSnapshot, FleetUnit } from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { getDeadlineSeverity } from '@/lib/format';
import { OverviewView, type NavTab } from './OverviewView';
import { ProductionView } from './ProductionView';
import { InventoryView } from './InventoryView';
import { FleetHub, type FleetSubTab } from './FleetHub';
import { AttendanceView } from './AttendanceView';
import { AdminView } from './AdminView';
import { FleetUnitDrawer } from './FleetUnitDrawer';

const BASE_NAV_ITEMS: {
  id: NavTab;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}[] = [
  {
    id: 'resumen',
    label: 'Resumen Operativo',
    subtitle: 'Estado general y alertas',
    icon: LayoutDashboard,
  },
  {
    id: 'maquinaria',
    label: 'Maquinaria',
    subtitle: 'Producción y costes',
    icon: Factory,
  },
  {
    id: 'inventario',
    label: 'Acopios e Inventario',
    subtitle: 'Existencias y movimientos',
    icon: Layers,
  },
  {
    id: 'flota',
    label: 'Flotas de Vehículos',
    subtitle: 'Unidades, taller, ITV y consumos',
    icon: Truck,
  },
  {
    id: 'presencia',
    label: 'Control de Presencia',
    subtitle: 'Fichajes, zonas y equipos',
    icon: UserCheck,
  },
  {
    id: 'administracion',
    label: 'Administración',
    subtitle: 'Parámetros, usuarios y altas/bajas',
    icon: Shield,
    adminOnly: true,
  },
];

const ROLE_DISPLAY: Record<AuthUserSession['role'], string> = {
  administrador: 'Administrador',
  encargado: 'Encargado',
  consulta: 'Consulta (Lectura)',
};

export function ErpWorkspace({
  initialSnapshot,
  currentUser,
  onLogout,
}: {
  initialSnapshot: ErpSnapshot;
  currentUser: AuthUserSession;
  onLogout: () => void;
}) {
  const [data, setData] = useState<ErpSnapshot>(initialSnapshot);
  const [activeTab, setActiveTab] = useState<NavTab>('resumen');
  const [fleetSubTab, setFleetSubTab] = useState<FleetSubTab>('unidades');
  const [selectedUnitId, setSelectedUnitId] = useState<number | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const navItems = BASE_NAV_ITEMS.filter(
    (item) => !item.adminOnly || currentUser.role === 'administrador',
  );

  async function refreshSnapshot() {
    setRefreshing(true);
    setLoadError('');
    try {
      const res = await erpFetch('/api/erp/snapshot', { cache: 'no-store' });
      const json = await res.json();
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok) throw new Error(json.error || 'Error al sincronizar');
      setData(json as ErpSnapshot);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Error de conexión');
    } finally {
      setRefreshing(false);
    }
  }

  const selectedUnit =
    selectedUnitId !== null
      ? data.fleetUnits.find((u) => u.id === selectedUnitId) ?? null
      : null;

  const urgentAlertsCount =
    data.stockpiles.filter((s) => s.current_tons <= s.min_alert_tons).length +
    data.complianceDeadlines.filter((d) => getDeadlineSeverity(d).level !== 'vigente').length;

  const activeNavMeta = navItems.find((n) => n.id === activeTab) ?? navItems[0];

  function handleSelectUnit(unit: FleetUnit) {
    setSelectedUnitId(unit.id);
  }

  function handleNavigate(tab: NavTab, subTab?: string) {
    if (tab === 'administracion' && currentUser.role !== 'administrador') return;
    setActiveTab(tab);
    if (
      tab === 'flota' &&
      (subTab === 'unidades' || subTab === 'mantenimiento' || subTab === 'consumos')
    ) {
      setFleetSubTab(subTab);
    }
    setMobileNavOpen(false);
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Sidebar Navigation (288px) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-72 shrink-0 bg-slate-900 text-slate-100 flex flex-col justify-between transition-transform duration-200 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="overflow-y-auto">
          {/* Brand Zone: Company Logo + Company Name */}
          <div className="h-16 px-4 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {data.settings.app_config?.logo_url && (
                <img
                  src={data.settings.app_config.logo_url}
                  alt={data.settings.general.company_name}
                  referrerPolicy="no-referrer"
                  className="h-8 max-w-[72px] object-contain shrink-0"
                />
              )}
              <span className="font-display text-sm font-bold tracking-tight text-white truncate">
                {data.settings.general.company_name ||
                  data.settings.app_config?.app_name ||
                  'CanteraGestión'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="p-1 text-slate-400 hover:text-white lg:hidden shrink-0"
              aria-label="Cerrar menú"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Primary Navigation — Thematic Modules */}
          <nav className="p-3 space-y-1" aria-label="Módulos del ERP">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-left transition-colors ${
                    isActive
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium leading-tight whitespace-nowrap truncate">
                      {item.label}
                    </div>
                    <div
                      className={`text-xs truncate ${
                        isActive ? 'text-amber-100' : 'text-slate-400'
                      }`}
                    >
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          {/* Direct Worker Portal Entry */}
          <div className="px-3 pt-3 mt-2 border-t border-slate-800">
            <p className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Acceso Trabajadores
            </p>
            <Link
              href="/fichaje"
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-left bg-slate-800/80 text-amber-300 hover:bg-slate-800 hover:text-amber-200 transition-colors"
            >
              <ClipboardClock className="h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-medium leading-tight whitespace-nowrap truncate">
                  Portal Trabajadores
                </div>
                <div className="text-xs text-slate-400 truncate">
                  Acceso único por PIN
                </div>
              </div>
            </Link>
          </div>
        </div>

        {/* Bottom Session + Operational Summary */}
        <div className="p-4 border-t border-slate-800 text-xs text-slate-400 space-y-2.5">
          <div className="pb-2 border-b border-slate-800">
            <div className="font-medium text-slate-100 truncate">{currentUser.fullName}</div>
            <div className="text-[11px] text-amber-400 truncate">
              {ROLE_DISPLAY[currentUser.role]} · @{currentUser.username}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span>Avisos activos</span>
            <span className="font-mono font-semibold text-amber-400 tabular-nums">
              {urgentAlertsCount}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Unidades en ficha</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {data.fleetUnits.length}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <a
              href="/api/erp/schema"
              download="schema_mariadb.sql"
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>SQL</span>
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-red-900/60 hover:text-red-200 rounded-md transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="p-2 -ml-2 text-slate-600 hover:text-slate-900 lg:hidden"
              aria-label="Abrir menú"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2.5 text-sm min-w-0">
              {data.settings.app_config?.logo_url && (
                <img
                  src={data.settings.app_config.logo_url}
                  alt={data.settings.general.company_name}
                  referrerPolicy="no-referrer"
                  className="h-7 max-w-[90px] object-contain shrink-0"
                />
              )}
              <span className="font-display font-bold text-slate-900 truncate">
                {data.settings.general.company_name}
              </span>
              <span className="text-slate-300 hidden sm:inline shrink-0" aria-hidden="true">
                /
              </span>
              <h1 className="font-medium text-slate-600 hidden sm:inline truncate">
                {activeNavMeta.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={refreshSnapshot}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{refreshing ? 'Sincronizando...' : 'Actualizar'}</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 max-w-[1800px] w-full mx-auto">
          {currentUser.role === 'consulta' && (
            <div className="mb-4 p-3 text-xs text-slate-700 bg-slate-100 border border-slate-200 rounded-md">
              Sesión en <strong>modo consulta (solo lectura)</strong>. Las modificaciones están deshabilitadas para este rol.
            </div>
          )}

          {loadError && (
            <div className="mb-4 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md flex items-center justify-between">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={refreshSnapshot}
                className="underline font-medium"
              >
                Reintentar
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'resumen' && (
                <OverviewView
                  data={data}
                  onNavigate={handleNavigate}
                  onSelectUnit={handleSelectUnit}
                />
              )}
              {activeTab === 'maquinaria' && (
                <ProductionView data={data} onRefresh={refreshSnapshot} />
              )}
              {activeTab === 'inventario' && (
                <InventoryView data={data} onRefresh={refreshSnapshot} />
              )}
              {activeTab === 'flota' && (
                <FleetHub
                  data={data}
                  subTab={fleetSubTab}
                  onSubTabChange={setFleetSubTab}
                  onSelectUnit={handleSelectUnit}
                  onRefresh={refreshSnapshot}
                />
              )}
              {activeTab === 'presencia' && (
                <AttendanceView data={data} onRefresh={refreshSnapshot} />
              )}
              {activeTab === 'administracion' && currentUser.role === 'administrador' && (
                <AdminView data={data} onRefresh={refreshSnapshot} />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Unified Vehicle/Machinery Drawer */}
      {selectedUnit && (
        <FleetUnitDrawer
          unit={selectedUnit}
          data={data}
          onClose={() => setSelectedUnitId(null)}
          onRefresh={refreshSnapshot}
        />
      )}
    </div>
  );
}
