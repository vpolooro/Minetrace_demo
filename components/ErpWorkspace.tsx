'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ClipboardClock,
  Download,
  Factory,
  Files,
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
import type { AppModuleId, AuthUserSession, ErpSnapshot, FleetUnit } from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { getDeadlineSeverity } from '@/lib/format';
import {
  getAppUserRoleLabel,
  getModulePermissions,
  hasModulePermission,
} from '@/lib/permissions';
import { OverviewView, type NavTab } from './OverviewView';
import { ProductionView } from './ProductionView';
import { InventoryView } from './InventoryView';
import { FleetHub, type FleetSubTab } from './FleetHub';
import { AttendanceView } from './AttendanceView';
import { DocumentManagementView } from './DocumentManagementView';
import { AdminView } from './AdminView';
import { FleetUnitDrawer } from './FleetUnitDrawer';
import { BrandLogo, BrandWordmark } from './BrandMark';
import { DEFAULT_APP_LOGO_URL, DEFAULT_APP_NAME, DEFAULT_APP_VERSION } from '@/lib/brand';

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
    id: 'documentos',
    label: 'Gestión Documental',
    subtitle: 'Calidad, PRL, ambiental y permisos',
    icon: Files,
  },
  {
    id: 'administracion',
    label: 'Administración',
    subtitle: 'Parámetros, usuarios y altas/bajas',
    icon: Shield,
    adminOnly: true,
  },
];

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
  const rolePermissions = data.settings.role_permissions;
  const userPermissions = data.settings.user_permissions;

  const navItems = BASE_NAV_ITEMS.filter((item) =>
    hasModulePermission(
      currentUser.role,
      item.id as AppModuleId,
      'read',
      rolePermissions,
      userPermissions,
      currentUser.userId,
    ),
  );

  const [activeTab, setActiveTab] = useState<NavTab>(
    () => (navItems[0]?.id as NavTab) ?? 'resumen',
  );
  const [fleetSubTab, setFleetSubTab] = useState<FleetSubTab>('unidades');
  const [attendanceSubTab, setAttendanceSubTab] = useState<'fichajes' | 'plano'>('fichajes');
  const [inventorySubTab, setInventorySubTab] = useState<'acopios' | 'plano'>('acopios');
  const [inventoryMapZone, setInventoryMapZone] = useState<string | undefined>(undefined);
  const [selectedUnitId, setSelectedUnitId] = useState<number | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const effectiveTab: NavTab = navItems.some((n) => n.id === activeTab)
    ? activeTab
    : (navItems[0]?.id ?? 'resumen');

  const activeModulePerms = getModulePermissions(
    currentUser.role,
    effectiveTab as AppModuleId,
    rolePermissions,
    userPermissions,
    currentUser.userId,
  );
  const resumenPerms = getModulePermissions(
    currentUser.role,
    'resumen',
    rolePermissions,
    userPermissions,
    currentUser.userId,
  );
  const prodPerms = getModulePermissions(
    currentUser.role,
    'maquinaria',
    rolePermissions,
    userPermissions,
    currentUser.userId,
  );
  const invPerms = getModulePermissions(
    currentUser.role,
    'inventario',
    rolePermissions,
    userPermissions,
    currentUser.userId,
  );
  const fleetPerms = getModulePermissions(
    currentUser.role,
    'flota',
    rolePermissions,
    userPermissions,
    currentUser.userId,
  );
  const presencePerms = getModulePermissions(
    currentUser.role,
    'presencia',
    rolePermissions,
    userPermissions,
    currentUser.userId,
  );
  const documentosPerms = getModulePermissions(
    currentUser.role,
    'documentos',
    rolePermissions,
    userPermissions,
    currentUser.userId,
  );
  const adminPerms = getModulePermissions(
    currentUser.role,
    'administracion',
    rolePermissions,
    userPermissions,
    currentUser.userId,
  );

  const autoSyncEnabled = data.settings.app_config?.sql?.auto_sync !== false;
  const onLogoutRef = useRef(onLogout);
  const silentSyncInFlightRef = useRef(false);
  const lastSilentSyncAtRef = useRef(0);

  useEffect(() => {
    onLogoutRef.current = onLogout;
  }, [onLogout]);

  async function refreshSnapshot() {
    setRefreshing(true);
    setLoadError('');
    try {
      const res = await erpFetch('/api/erp/snapshot', { cache: 'no-store' });
      const json = await res.json();
      if (res.status === 401) {
        onLogoutRef.current();
        return;
      }
      if (!res.ok) throw new Error(json.error || 'Error al sincronizar');
      lastSilentSyncAtRef.current = Date.now();
      setData(json as ErpSnapshot);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Error de conexión');
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (!autoSyncEnabled) return;

    async function runSilentSync() {
      if (silentSyncInFlightRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSilentSyncAtRef.current < 8000) return;
      silentSyncInFlightRef.current = true;
      try {
        const res = await erpFetch('/api/erp/snapshot', { cache: 'no-store' });
        if (res.status === 401) {
          onLogoutRef.current();
          return;
        }
        if (res.ok) {
          const json = (await res.json()) as ErpSnapshot;
          lastSilentSyncAtRef.current = Date.now();
          setData(json);
        }
      } catch {
        // Silent background sync ignores transient network interruptions
      } finally {
        silentSyncInFlightRef.current = false;
      }
    }

    const intervalId = window.setInterval(runSilentSync, 15000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void runSilentSync();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [autoSyncEnabled]);

  const selectedUnit =
    selectedUnitId !== null
      ? data.fleetUnits.find((u) => u.id === selectedUnitId) ?? null
      : null;

  const urgentAlertsCount =
    data.stockpiles.filter((s) => s.current_tons <= s.min_alert_tons).length +
    data.complianceDeadlines.filter((d) => getDeadlineSeverity(d).level !== 'vigente').length;

  const activeNavMeta =
    navItems.find((n) => n.id === effectiveTab) ?? navItems[0] ?? BASE_NAV_ITEMS[0];

  function handleSelectUnit(unit: FleetUnit) {
    setSelectedUnitId(unit.id);
  }

  function handleNavigate(tab: NavTab, subTab?: string) {
    if (
      !hasModulePermission(
        currentUser.role,
        tab as AppModuleId,
        'read',
        rolePermissions,
        userPermissions,
        currentUser.userId,
      )
    ) {
      return;
    }
    setActiveTab(tab);
    if (
      tab === 'flota' &&
      (subTab === 'unidades' || subTab === 'mantenimiento' || subTab === 'consumos')
    ) {
      setFleetSubTab(subTab);
    }
    if (tab === 'presencia') {
      setAttendanceSubTab(subTab === 'plano' ? 'plano' : 'fichajes');
    }
    if (tab === 'inventario') {
      if (subTab?.startsWith('plano:')) {
        setInventorySubTab('plano');
        setInventoryMapZone(subTab.slice('plano:'.length));
      } else if (subTab === 'plano') {
        setInventorySubTab('plano');
        setInventoryMapZone(undefined);
      } else {
        setInventorySubTab('acopios');
        setInventoryMapZone(undefined);
      }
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
          {/* Brand Zone: MINETRACE Logo + Two-Tone Wordmark + Company Subtitle */}
          <div className="h-16 px-4 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo
                src={DEFAULT_APP_LOGO_URL}
                alt={DEFAULT_APP_NAME}
                className="h-9 w-auto max-w-[60px] object-contain shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5 text-base leading-tight truncate">
                  <BrandWordmark name={DEFAULT_APP_NAME} theme="dark" />
                </div>
                {data.settings.general.company_name && (
                  <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                    {data.settings.general.company_logo_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={data.settings.general.company_logo_url}
                        alt={data.settings.general.company_name}
                        referrerPolicy="no-referrer"
                        className="h-3.5 w-auto max-w-[24px] object-contain rounded-xs bg-white/95 px-0.5 shrink-0"
                      />
                    )}
                    <span className="text-[11px] text-slate-400 truncate leading-tight">
                      {data.settings.general.company_name}
                    </span>
                  </div>
                )}
              </div>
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
        </div>

        {/* Bottom Session + Operational Summary */}
        <div className="p-4 border-t border-slate-800 text-xs text-slate-400 space-y-2.5">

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
              <BrandLogo
                src={DEFAULT_APP_LOGO_URL}
                alt={DEFAULT_APP_NAME}
                className="h-8 w-auto max-w-[54px] object-contain shrink-0"
              />
              <BrandWordmark
                name={DEFAULT_APP_NAME}
                theme="light"
                className="text-base shrink-0"
              />
              <span className="text-slate-300 hidden md:inline shrink-0" aria-hidden="true">
                /
              </span>
              <div className="hidden md:flex items-center gap-2 min-w-0">
                {data.settings.general.company_logo_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={data.settings.general.company_logo_url}
                    alt={data.settings.general.company_name}
                    referrerPolicy="no-referrer"
                    className="h-6 w-auto max-w-[44px] object-contain shrink-0"
                  />
                )}
                <span className="font-medium text-slate-700 truncate">
                  {data.settings.general.company_name}
                </span>
              </div>
              <span className="text-slate-300 hidden sm:inline shrink-0" aria-hidden="true">
                /
              </span>
              <h1 className="font-medium text-slate-500 hidden sm:inline truncate">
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
          {!activeModulePerms.create && !activeModulePerms.modify && effectiveTab !== 'resumen' && (
            <div className="mb-4 p-3 text-xs text-slate-700 bg-slate-100 border border-slate-200 rounded-md">
              Tu perfil (<strong>{getAppUserRoleLabel(currentUser.role)}</strong>) tiene permiso de <strong>solo lectura</strong> en <strong>{activeNavMeta.label}</strong>. Las opciones de creación y modificación están ocultas para este apartado.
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

          {navItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-2">
              <Shield className="h-8 w-8 text-slate-400 mx-auto" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Sin apartados habilitados
              </h2>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Tu cuenta no tiene apartados visibles configurados en este momento. Contacta con el administrador para asignar acceso a las secciones correspondientes.
              </p>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={effectiveTab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {effectiveTab === 'resumen' && (
                  <OverviewView
                    data={data}
                    onNavigate={handleNavigate}
                    onSelectUnit={handleSelectUnit}
                    permissions={resumenPerms}
                  />
                )}
                {effectiveTab === 'maquinaria' && (
                  <ProductionView
                    data={data}
                    onRefresh={refreshSnapshot}
                    permissions={prodPerms}
                  />
                )}
                {effectiveTab === 'inventario' && (
                  <InventoryView
                    key={`${inventorySubTab}-${inventoryMapZone ?? ''}`}
                    data={data}
                    onRefresh={refreshSnapshot}
                    permissions={invPerms}
                    initialSubTab={inventorySubTab}
                    initialMapZone={inventoryMapZone}
                  />
                )}
                {effectiveTab === 'flota' && (
                  <FleetHub
                    data={data}
                    subTab={fleetSubTab}
                    onSubTabChange={setFleetSubTab}
                    onSelectUnit={handleSelectUnit}
                    onRefresh={refreshSnapshot}
                    permissions={fleetPerms}
                  />
                )}
                {effectiveTab === 'presencia' && (
                  <AttendanceView
                    key={attendanceSubTab}
                    data={data}
                    onRefresh={refreshSnapshot}
                    permissions={presencePerms}
                    initialSubTab={attendanceSubTab}
                  />
                )}
                {effectiveTab === 'documentos' && (
                  <DocumentManagementView
                    data={data}
                    onRefresh={refreshSnapshot}
                    permissions={documentosPerms}
                  />
                )}
                {effectiveTab === 'administracion' && adminPerms.read && (
                  <AdminView
                    data={data}
                    onRefresh={refreshSnapshot}
                    permissions={adminPerms}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </main>

        <footer className="px-4 sm:px-6 lg:px-8 py-2.5 border-t border-slate-200 bg-white/80 flex items-center justify-end">
          <span className="text-xs font-mono text-slate-500">
            {DEFAULT_APP_VERSION}
          </span>
        </footer>
      </div>

      {/* Unified Vehicle/Machinery Drawer */}
      {selectedUnit && (
        <FleetUnitDrawer
          unit={selectedUnit}
          data={data}
          onClose={() => setSelectedUnitId(null)}
          onRefresh={refreshSnapshot}
          canModify={fleetPerms.modify}
        />
      )}
    </div>
  );
}
