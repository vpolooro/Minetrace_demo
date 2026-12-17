'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardClock,
  Clock,
  Delete,
  History,
  KeyRound,
  Keyboard,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Truck,
  User,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AttendanceLog,
  FleetCategory,
  WorkerDirectoryItem,
  WorkerPortalData,
  WorkerRole,
  WorkerRoleConfig,
} from '@/lib/types';
import { setWorkerBearerToken, workerFetch } from '@/lib/client-auth';
import {
  CATEGORY_LABELS,
  formatDateEs,
  formatNumber,
  getConfiguredWorkerRoles,
  getWorkerRoleLabel,
} from '@/lib/format';
import { BrandLogo, BrandWordmark } from './BrandMark';
import { DEFAULT_APP_VERSION } from '@/lib/brand';

interface DirectoryInfo {
  storageEngine: 'mariadb' | 'local-preview';
  companyName: string;
  companyLogoUrl?: string;
  appName: string;
  appLogoUrl: string;
  workers: WorkerDirectoryItem[];
  workerRoles?: WorkerRoleConfig[];
}

type MobileTab = 'fichar' | 'historial' | 'perfil';
type FleetQuickFilter = 'todos' | 'maquinaria' | 'camion' | 'vehiculos' | 'externos';

const PAUSE_PRESETS = [0, 15, 30, 45, 60];

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

function calcPreviewHours(clockIn: string, clockOut: string, breakMins: number): number {
  const [h1, m1] = clockIn.split(':').map(Number);
  const [h2, m2] = clockOut.split(':').map(Number);
  if ([h1, m1, h2, m2].some((v) => Number.isNaN(v))) return 0;
  let diff = h2 * 60 + m2 - (h1 * 60 + m1);
  if (diff < 0) diff += 24 * 60;
  diff = Math.max(0, diff - Math.max(0, breakMins || 0));
  return Number((diff / 60).toFixed(2));
}

function getLocalTimeString(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getLocalDateString(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getWorkerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function matchesFleetFilter(category: FleetCategory, filter: FleetQuickFilter): boolean {
  if (filter === 'todos') return true;
  if (filter === 'maquinaria') return category === 'maquina';
  if (filter === 'camion') return category === 'camion';
  if (filter === 'externos') return category === 'alquiler' || category === 'contrata';
  return category === 'furgoneta' || category === 'coche';
}

function formatLogEquipment(
  log: AttendanceLog,
  fleetUnits: WorkerPortalData['fleetUnits'],
): string {
  const unitLabels = (log.used_unit_ids || [])
    .map((id) => {
      const u = fleetUnits.find((item) => item.id === id);
      return u ? `${u.internal_code} (${u.license_plate})` : null;
    })
    .filter(Boolean) as string[];
  const extra = log.used_equipment?.trim() ?? '';
  if (unitLabels.length === 0) return extra || 'Sin equipo especificado';
  if (!extra) return unitLabels.join(', ');
  const alreadyCovered = unitLabels.every((lbl) => extra.includes(lbl.split(' ')[0]));
  return alreadyCovered ? extra : `${unitLabels.join(', ')} · ${extra}`;
}

export function WorkerPortalClient({
  initialDirectory,
}: {
  initialDirectory: DirectoryInfo;
}) {
  const [directory, setDirectory] = useState<DirectoryInfo>(initialDirectory);
  const [portalData, setPortalData] = useState<WorkerPortalData | null>(null);

  // Mobile navigation state
  const [mobileTab, setMobileTab] = useState<MobileTab>('fichar');
  const [mobilePinStepOpen, setMobilePinStepOpen] = useState(false);

  // Worker Login / PIN Claim State
  const [dirRoleFilter, setDirRoleFilter] = useState<'todos' | WorkerRole>('todos');
  const [workerSearch, setWorkerSearch] = useState('');
  const [selectedLoginWorkerId, setSelectedLoginWorkerId] = useState<number>(
    initialDirectory.workers[0]?.id ?? 0,
  );
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [claimStep, setClaimStep] = useState<1 | 2>(1);
  const [useTextKeyboard, setUseTextKeyboard] = useState(false);

  // Live clock & quick date helpers (initialized post-mount to avoid SSR mismatch)
  const [liveTime, setLiveTime] = useState<string>('08:00');
  const [todayIso, setTodayIso] = useState<string>('2026-12-15');
  const [yesterdayIso, setYesterdayIso] = useState<string>('2026-12-14');

  // Authenticated Portal Form State
  const [mode, setMode] = useState<'completado' | 'en_jornada'>('completado');
  const [rolePerformed, setRolePerformed] = useState<WorkerRole>('maquinista');
  const [labor, setLabor] = useState<string>('Extracción y Arranque en Frente');
  const [workCenter, setWorkCenter] = useState<string>('');
  const [workZone, setWorkZone] = useState<string>('');
  const [fleetFilter, setFleetFilter] = useState<FleetQuickFilter>('todos');
  const [selectedUnitIds, setSelectedUnitIds] = useState<number[]>([]);
  const [customEquipment, setCustomEquipment] = useState<string>('');
  const [workDate, setWorkDate] = useState<string>('2026-12-15');
  const [shiftLabel, setShiftLabel] = useState<string>('Mañana (07:00-15:00)');
  const [clockIn, setClockIn] = useState<string>('07:00');
  const [clockOut, setClockOut] = useState<string>('15:30');
  const [breakMinutes, setBreakMinutes] = useState<string>('30');
  const [manualHours, setManualHours] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // History filter
  const [historyFilter, setHistoryFilter] = useState<'todos' | 'completado' | 'en_jornada'>(
    'todos',
  );

  // Active shift clock-out & mid-shift role switch state
  const [closeTime, setCloseTime] = useState<string>('15:30');
  const [closeBreak, setCloseBreak] = useState<string>('30');
  const [closeNotes, setCloseNotes] = useState<string>('');
  const [showSwitchRolePanel, setShowSwitchRolePanel] = useState(false);
  const [switchRole, setSwitchRole] = useState<WorkerRole>('');
  const [switchLabor, setSwitchLabor] = useState<string>('Carga de Camiones y Bañeras');
  const [switchTime, setSwitchTime] = useState<string>('11:00');
  const [switchBreak, setSwitchBreak] = useState<string>('0');
  const [switchZone, setSwitchZone] = useState<string>('');
  const [switchEquipment, setSwitchEquipment] = useState<string>('');
  const [switchNotes, setSwitchNotes] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    const syncNow = () => {
      const now = new Date();
      setLiveTime(getLocalTimeString(now));
      const today = getLocalDateString(now);
      const yest = new Date(now);
      yest.setDate(now.getDate() - 1);
      setTodayIso(today);
      setYesterdayIso(getLocalDateString(yest));
    };
    syncNow();
    const timer = window.setInterval(syncNow, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedLoginWorker =
    directory.workers.find((w) => w.id === selectedLoginWorkerId) ??
    directory.workers[0];

  const normalizedSearch = workerSearch.trim().toLowerCase();
  const visibleLoginWorkers = directory.workers.filter((w) => {
    const roleMatch = dirRoleFilter === 'todos' || w.role_type === dirRoleFilter;
    const textMatch =
      !normalizedSearch ||
      w.full_name.toLowerCase().includes(normalizedSearch) ||
      w.employee_code.toLowerCase().includes(normalizedSearch) ||
      w.work_center.toLowerCase().includes(normalizedSearch);
    return roleMatch && textMatch;
  });

  async function loadWorkerPortal() {
    const res = await workerFetch('/api/worker/portal', { cache: 'no-store' });
    const json = await res.json();
    if (res.status === 401) {
      handleWorkerLogout();
      return;
    }
    if (!res.ok) throw new Error(json.error || 'No se pudo cargar su ficha.');
    const loaded = json as WorkerPortalData;
    setPortalData(loaded);
    setRolePerformed(loaded.worker.role_type);
    setWorkCenter(loaded.worker.work_center);
    setShiftLabel(loaded.worker.scheduled_shift);
    setBreakMinutes(String(loaded.settings.presence.default_break_minutes ?? 30));
    setCloseBreak(String(loaded.settings.presence.default_break_minutes ?? 30));
    setWorkZone((prev) => prev || loaded.settings.general.work_zones[0] || '');

    const matchingUnit = loaded.fleetUnits.find((u) =>
      u.quarry_zone
        .toLowerCase()
        .includes(loaded.worker.work_center.split('·')[0].trim().toLowerCase()),
    );
    if (matchingUnit && selectedUnitIds.length === 0) {
      setSelectedUnitIds([matchingUnit.id]);
    }
  }

  async function submitWorkerAuth(finalPin: string, finalConfirmPin: string) {
    if (!selectedLoginWorker) return;
    setErrorMsg('');

    if (finalPin.trim().length < 4) {
      setErrorMsg('El PIN debe tener al menos 4 dígitos o caracteres.');
      return;
    }

    if (!selectedLoginWorker.has_pin && finalPin !== finalConfirmPin) {
      setErrorMsg('Los códigos PIN introducidos no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/worker-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: selectedLoginWorker.has_pin ? 'login' : 'claim_pin',
          worker_id: selectedLoginWorker.id,
          pin: finalPin,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Acceso denegado.');
      setWorkerBearerToken(json.token);
      setPinInput('');
      setConfirmPinInput('');
      setClaimStep(1);
      setMobilePinStepOpen(false);
      setMobileTab('fichar');
      setWorkDate(todayIso);
      setCloseTime(liveTime);
      await loadWorkerPortal();
    } catch (err) {
      setWorkerBearerToken(null);
      setErrorMsg(err instanceof Error ? err.message : 'Error de autenticación');
      if (!useTextKeyboard) {
        if (!selectedLoginWorker.has_pin && claimStep === 2) {
          setConfirmPinInput('');
        } else {
          setPinInput('');
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleWorkerAuthForm(e: React.FormEvent) {
    e.preventDefault();
    if (selectedLoginWorker && !selectedLoginWorker.has_pin && !useTextKeyboard && claimStep === 1) {
      if (pinInput.length < 4) {
        setErrorMsg('Introduce al menos 4 dígitos para tu PIN.');
        return;
      }
      setErrorMsg('');
      setClaimStep(2);
      return;
    }
    void submitWorkerAuth(pinInput, confirmPinInput);
  }

  function handleKeypadDigit(digit: string) {
    setErrorMsg('');
    if (selectedLoginWorker && !selectedLoginWorker.has_pin && claimStep === 2) {
      setConfirmPinInput((prev) => (prev.length < 12 ? prev + digit : prev));
    } else {
      setPinInput((prev) => (prev.length < 12 ? prev + digit : prev));
    }
  }

  function handleKeypadBackspace() {
    setErrorMsg('');
    if (selectedLoginWorker && !selectedLoginWorker.has_pin && claimStep === 2) {
      setConfirmPinInput((prev) => prev.slice(0, -1));
    } else {
      setPinInput((prev) => prev.slice(0, -1));
    }
  }

  function handleKeypadClear() {
    setErrorMsg('');
    if (selectedLoginWorker && !selectedLoginWorker.has_pin && claimStep === 2) {
      setConfirmPinInput('');
    } else {
      setPinInput('');
    }
  }

  function selectLoginWorker(workerItem: WorkerDirectoryItem) {
    setSelectedLoginWorkerId(workerItem.id);
    setPinInput('');
    setConfirmPinInput('');
    setClaimStep(1);
    setErrorMsg('');
    setMobilePinStepOpen(true);
  }

  async function refreshPortalAndDirectory() {
    setRefreshing(true);
    try {
      if (portalData) {
        await loadWorkerPortal();
      } else {
        const res = await fetch('/api/auth/worker-login', { cache: 'no-store' });
        if (res.ok) {
          setDirectory((await res.json()) as DirectoryInfo);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al sincronizar');
    } finally {
      setRefreshing(false);
    }
  }

  function handleWorkerLogout() {
    setWorkerBearerToken(null);
    setPortalData(null);
    setPinInput('');
    setConfirmPinInput('');
    setClaimStep(1);
    setMobilePinStepOpen(false);
    setMobileTab('fichar');
    setSuccessMsg('');
    setErrorMsg('');
    fetch('/api/auth/worker-login', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setDirectory(d as DirectoryInfo);
      })
      .catch(() => {});
  }

  // =========================================================================
  // 1. UNAUTHENTICATED MOBILE-FIRST WORKER LOGIN SCREEN (TACTILE PIN PAD)
  // =========================================================================
  if (!portalData) {
    const activePinValue =
      selectedLoginWorker && !selectedLoginWorker.has_pin && claimStep === 2
        ? confirmPinInput
        : pinInput;

    const pinPanel = selectedLoginWorker ? (
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        {/* Mobile Back to Worker List */}
        <div className="flex items-center justify-between gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => {
              setMobilePinStepOpen(false);
              setErrorMsg('');
            }}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 -ml-2 text-sm font-medium text-slate-700 hover:text-slate-900 rounded-xl active:bg-slate-100"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Cambiar trabajador</span>
          </button>
          <span className="font-mono text-xs text-slate-500">
            {selectedLoginWorker.employee_code}
          </span>
        </div>

        {/* Selected Worker Summary with 3:4 Carnet Photo */}
        <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100">
          <div className="h-16 w-12 rounded-xl border border-slate-200 bg-slate-900 text-white font-display font-bold text-sm overflow-hidden flex items-center justify-center shrink-0">
            {selectedLoginWorker.photo_url ? (
              <img
                src={selectedLoginWorker.photo_url}
                alt={`Foto carnet de ${selectedLoginWorker.full_name}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              getWorkerInitials(selectedLoginWorker.full_name)
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {selectedLoginWorker.full_name}
            </h2>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              {getWorkerRoleLabel(selectedLoginWorker.role_type, directory.workerRoles)} ·{' '}
              {selectedLoginWorker.work_center}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleWorkerAuthForm} className="space-y-4">
          {/* Instruction & Keyboard Mode Toggle */}
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {selectedLoginWorker.has_pin
                  ? 'Introduce tu PIN personal'
                  : claimStep === 1 || useTextKeyboard
                    ? 'Primer acceso: crea tu PIN'
                    : 'Confirma tu nuevo PIN'}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {selectedLoginWorker.has_pin
                  ? 'Acceso privado a tus jornadas e historial'
                  : 'Mínimo 4 dígitos para proteger tus partes'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setUseTextKeyboard((v) => !v);
                setErrorMsg('');
              }}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors shrink-0"
            >
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{useTextKeyboard ? 'Teclado PIN' : 'Teclado'}</span>
            </button>
          </div>

          {useTextKeyboard ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {selectedLoginWorker.has_pin
                    ? 'PIN o clave personal'
                    : 'Nuevo PIN personal (4–16 caracteres)'}
                </label>
                <input
                  required
                  type="password"
                  minLength={4}
                  maxLength={16}
                  autoComplete="current-password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="••••"
                  className="w-full min-h-[48px] px-4 py-2.5 text-base border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {!selectedLoginWorker.has_pin && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Repite tu nuevo PIN
                  </label>
                  <input
                    required
                    type="password"
                    minLength={4}
                    maxLength={16}
                    value={confirmPinInput}
                    onChange={(e) => setConfirmPinInput(e.target.value)}
                    placeholder="••••"
                    className="w-full min-h-[48px] px-4 py-2.5 text-base border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Visual PIN Slot Indicator */}
              <div className="flex flex-col items-center justify-center py-3 bg-slate-50 border border-slate-200 rounded-2xl">
                <div className="flex items-center gap-3 min-h-[28px]">
                  {Array.from({ length: Math.max(4, Math.min(8, activePinValue.length || 4)) }).map(
                    (_, idx) => {
                      const filled = idx < activePinValue.length;
                      return (
                        <span
                          key={idx}
                          className={`h-3.5 w-3.5 rounded-full transition-colors ${
                            filled ? 'bg-slate-900' : 'border-2 border-slate-300 bg-white'
                          }`}
                        />
                      );
                    },
                  )}
                </div>
                <span className="text-[11px] font-mono text-slate-500 mt-1.5 tabular-nums">
                  {activePinValue.length} dígitos introducidos
                </span>
              </div>

              {/* Glove-Friendly Tactile Numeric Keypad */}
              <div className="grid grid-cols-3 gap-2.5 select-none">
                {KEYPAD_KEYS.map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleKeypadDigit(digit)}
                    className="h-14 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-[0.97] active:bg-slate-300 text-xl font-mono font-semibold text-slate-900 transition-transform flex items-center justify-center"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleKeypadClear}
                  className="h-14 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 active:scale-[0.97] text-xs font-semibold text-slate-600 transition-transform flex items-center justify-center"
                >
                  Limpiar
                </button>
                <button
                  type="button"
                  onClick={() => handleKeypadDigit('0')}
                  className="h-14 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-[0.97] active:bg-slate-300 text-xl font-mono font-semibold text-slate-900 transition-transform flex items-center justify-center"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleKeypadBackspace}
                  aria-label="Borrar último dígito"
                  className="h-14 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 active:scale-[0.97] text-slate-700 transition-transform flex items-center justify-center"
                >
                  <Delete className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {!selectedLoginWorker.has_pin && claimStep === 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setClaimStep(1);
                    setConfirmPinInput('');
                    setErrorMsg('');
                  }}
                  className="w-full min-h-[40px] text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Volver a elegir el primer PIN
                </button>
              )}
            </div>
          )}

          {/* Primary Submit CTA */}
          <button
            type="submit"
            disabled={submitting || activePinValue.length < 4}
            className="w-full h-12 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all disabled:opacity-50"
          >
            {selectedLoginWorker.has_pin ? (
              <Lock className="h-4 w-4" aria-hidden="true" />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {submitting
                ? 'Validando...'
                : selectedLoginWorker.has_pin
                  ? 'Entrar a Mi Portal'
                  : !useTextKeyboard && claimStep === 1
                    ? 'Continuar y Confirmar PIN'
                    : 'Activar PIN y Entrar'}
            </span>
          </button>
        </form>
      </div>
    ) : null;

    return (
      <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
        {/* Compact Dark Brand Header */}
        <header className="bg-slate-900 text-white border-b border-slate-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo
                src={directory.appLogoUrl}
                alt={directory.appName || 'MINETRACE'}
                className="h-8 w-auto max-w-[56px] object-contain shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5 text-sm sm:text-base leading-tight truncate">
                  <BrandWordmark name={directory.appName} theme="dark" />
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                  {directory.companyLogoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={directory.companyLogoUrl}
                      alt={directory.companyName}
                      referrerPolicy="no-referrer"
                      className="h-3.5 w-auto max-w-[24px] object-contain rounded-xs bg-white px-0.5 shrink-0"
                    />
                  )}
                  <span className="text-[11px] text-slate-400 truncate leading-tight">
                    {directory.companyName}
                  </span>
                </div>
              </div>
            </div>

            <Link
              href="/"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-medium bg-slate-800 text-slate-200 hover:bg-slate-700 rounded-xl whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Acceso ERP</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-8">
          <div className="mb-5">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Portal Móvil de Fichajes
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Selecciona tu nombre e introduce tu PIN personal para fichar y consultar tus horas.
            </p>
          </div>

          {directory.workers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
              No hay trabajadores activos dados de alta. Contacta con el administrador.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Worker Directory (hidden on mobile when PIN step is open) */}
              <section
                className={`lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 ${
                  mobilePinStepOpen ? 'hidden lg:block' : 'block'
                }`}
              >
                {/* Search Input */}
                <div className="relative">
                  <Search
                    className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={workerSearch}
                    onChange={(e) => setWorkerSearch(e.target.value)}
                    placeholder="Buscar tu nombre o código..."
                    className="w-full min-h-[48px] pl-10 pr-10 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-amber-500"
                  />
                  {workerSearch && (
                    <button
                      type="button"
                      onClick={() => setWorkerSearch('')}
                      aria-label="Limpiar búsqueda"
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Horizontal Role Filter Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
                  <button
                    type="button"
                    onClick={() => setDirRoleFilter('todos')}
                    className={`min-h-[40px] px-3.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 transition-colors ${
                      dirRoleFilter === 'todos'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Todos ({directory.workers.length})
                  </button>
                  {getConfiguredWorkerRoles(directory.workerRoles, true).map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => setDirRoleFilter(r.code)}
                      className={`min-h-[40px] px-3.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 transition-colors ${
                        dirRoleFilter === r.code
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                {/* Touch-Friendly Tap Rows */}
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {visibleLoginWorkers.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500">
                      No se encontraron trabajadores con ese filtro.
                    </div>
                  ) : (
                    visibleLoginWorkers.map((w) => {
                      const selected = selectedLoginWorker?.id === w.id;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => selectLoginWorker(w)}
                          className={`w-full min-h-[68px] py-3 px-2.5 flex items-center gap-3.5 text-left transition-colors active:bg-slate-100 rounded-xl my-0.5 ${
                            selected ? 'lg:bg-amber-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div
                            className={`h-14 w-[42px] rounded-lg border overflow-hidden font-display font-bold text-xs flex items-center justify-center shrink-0 ${
                              selected
                                ? 'border-amber-500 bg-amber-600 text-white'
                                : 'border-slate-200 bg-slate-100 text-slate-700'
                            }`}
                          >
                            {w.photo_url ? (
                              <img
                                src={w.photo_url}
                                alt={`Foto carnet de ${w.full_name}`}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              getWorkerInitials(w.full_name)
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                              {w.full_name}
                            </div>
                            <div className="text-xs text-slate-500 truncate mt-0.5">
                              <span className="font-mono text-slate-600">{w.employee_code}</span>
                              <span aria-hidden="true"> · </span>
                              <span>
                                {getWorkerRoleLabel(w.role_type, directory.workerRoles)}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span className={w.has_pin ? 'text-emerald-700' : 'text-amber-700'}>
                                {w.has_pin ? 'PIN activo' : 'Activar PIN'}
                              </span>
                            </div>
                          </div>
                          <ChevronRight
                            className="h-5 w-5 text-slate-400 shrink-0"
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })
                  )}
                </div>
              </section>

              {/* Right Column: PIN Pad (full screen on mobile when selected, always visible on desktop) */}
              <section
                className={`lg:col-span-5 ${
                  mobilePinStepOpen ? 'block' : 'hidden lg:block'
                }`}
              >
                <AnimatePresence mode="wait">
                  <motion.div
                    key={selectedLoginWorker?.id ?? 'none'}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  >
                    {pinPanel}
                  </motion.div>
                </AnimatePresence>
              </section>
            </div>
          )}
        </main>
        <footer className="w-full max-w-7xl mx-auto px-4 sm:px-6 pb-4 flex justify-end">
          <span className="text-xs font-mono text-slate-500">{DEFAULT_APP_VERSION}</span>
        </footer>
      </div>
    );
  }

  // =========================================================================
  // 2. AUTHENTICATED MOBILE-FIRST WORKER PORTAL (OWN SHIFTS & HISTORY ONLY)
  // =========================================================================
  const { worker, fleetUnits, logs, settings } = portalData;
  const allRoles = getConfiguredWorkerRoles(settings.general.worker_roles);
  const activeRoles = getConfiguredWorkerRoles(settings.general.worker_roles, true);
  const activeShift = logs.find((l) => l.status === 'en_jornada') ?? null;
  const autoHours = calcPreviewHours(clockIn, clockOut, Number(breakMinutes));
  const displayedHours =
    settings.presence.allow_worker_manual_hours &&
    manualHours.trim() !== '' &&
    Number(manualHours) >= 0
      ? Number(manualHours)
      : autoHours;
  const totalWorkerHours = logs.reduce((acc, l) => acc + l.worked_hours, 0);
  const completedCount = logs.filter((l) => l.status === 'completado').length;

  const todayLogs = logs
    .filter((l) => l.work_date === todayIso)
    .sort((a, b) => a.clock_in.localeCompare(b.clock_in) || a.id - b.id);
  const todayTotalHours = todayLogs.reduce((acc, l) => acc + l.worked_hours, 0);
  const todayUniqueRoles = Array.from(
    new Set(todayLogs.map((l) => l.role_performed || worker.role_type)),
  );

  // Map date -> segment counts & distinct roles so History shows multi-role days clearly
  const logDaySegmentMap = new Map<
    number,
    { index: number; count: number; uniqueRolesCount: number; dayTotalHours: number }
  >();
  {
    const byDate = new Map<string, AttendanceLog[]>();
    for (const l of logs) {
      const list = byDate.get(l.work_date) ?? [];
      list.push(l);
      byDate.set(l.work_date, list);
    }
    for (const list of byDate.values()) {
      const ordered = [...list].sort(
        (a, b) => a.clock_in.localeCompare(b.clock_in) || a.id - b.id,
      );
      const uniqueRolesCount = new Set(
        ordered.map((item) => item.role_performed || worker.role_type),
      ).size;
      const dayTotalHours = ordered.reduce((acc, item) => acc + item.worked_hours, 0);
      ordered.forEach((item, idx) => {
        logDaySegmentMap.set(item.id, {
          index: idx + 1,
          count: ordered.length,
          uniqueRolesCount,
          dayTotalHours,
        });
      });
    }
  }

  const filteredFleetUnits = fleetUnits.filter((u) =>
    matchesFleetFilter(u.category, fleetFilter),
  );

  const filteredLogs = logs.filter(
    (l) => historyFilter === 'todos' || l.status === historyFilter,
  );

  function openSwitchRolePanel() {
    if (!activeShift) return;
    const currentRole = activeShift.role_performed || worker.role_type;
    const alternative = activeRoles.find((r) => r.code !== currentRole);
    setSwitchRole(alternative ? alternative.code : currentRole);
    setSwitchTime(liveTime);
    setSwitchBreak('0');
    setSwitchZone(activeShift.work_zone || settings.general.work_zones[0] || '');
    setSwitchEquipment(activeShift.used_equipment || '');
    setSwitchNotes('');
    setShowSwitchRolePanel(true);
    setErrorMsg('');
  }

  function prepareAdditionalTodaySegment() {
    const lastCompleted = [...todayLogs]
      .reverse()
      .find((l) => l.clock_out && l.clock_out.trim() !== '');
    const lastRole =
      todayLogs[todayLogs.length - 1]?.role_performed || worker.role_type;
    const nextRole =
      activeRoles.find((r) => r.code !== lastRole)?.code ?? worker.role_type;

    setMode('completado');
    setWorkDate(todayIso);
    setRolePerformed(nextRole);
    if (lastCompleted?.clock_out) {
      setClockIn(lastCompleted.clock_out);
      setClockOut(liveTime > lastCompleted.clock_out ? liveTime : '15:30');
    } else {
      setClockIn(liveTime);
    }
    setBreakMinutes('0');
    setManualHours('');
    setSuccessMsg('');
    setErrorMsg('');
    if (typeof document !== 'undefined') {
      document
        .getElementById('worker-shift-form')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function toggleUnit(unitId: number) {
    setSelectedUnitIds((prev) =>
      prev.includes(unitId) ? prev.filter((id) => id !== unitId) : [...prev, unitId],
    );
  }

  function appendPlantPreset(preset: string) {
    setCustomEquipment((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return preset;
      if (trimmed.includes(preset)) return trimmed;
      return `${trimmed}, ${preset}`;
    });
  }

  async function handleSubmitShift(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const selectedUnitText = selectedUnitIds
        .map((id) => {
          const u = fleetUnits.find((item) => item.id === id);
          return u ? `${u.internal_code} ${u.brand_model} (${u.license_plate})` : null;
        })
        .filter(Boolean)
        .join(' + ');

      const combinedEquipment = [selectedUnitText, customEquipment.trim()]
        .filter(Boolean)
        .join(' · ');

      const res = await workerFetch('/api/worker/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          work_date: workDate,
          role_performed: rolePerformed,
          labor: labor,
          work_center: workCenter,
          work_zone: workZone || workCenter,
          used_unit_ids: selectedUnitIds,
          used_equipment: combinedEquipment,
          shift_label: shiftLabel,
          clock_in: clockIn,
          clock_out: mode === 'en_jornada' ? null : clockOut,
          break_minutes: Number(breakMinutes) || 0,
          manual_worked_hours:
            mode === 'completado' &&
            settings.presence.allow_worker_manual_hours &&
            manualHours.trim() !== ''
              ? Number(manualHours)
              : null,
          status: mode,
          notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo guardar su jornada.');

      setNotes('');
      setManualHours('');
      setSuccessMsg(
        mode === 'en_jornada'
          ? `Entrada fichada a las ${clockIn} en ${workZone}.`
          : `Jornada guardada: ${formatNumber(
              json.worked_hours ?? displayedHours,
              2,
            )} h en ${workZone}.`,
      );
      await loadWorkerPortal();
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCloseActiveShift(e: React.FormEvent) {
    e.preventDefault();
    if (!activeShift) return;
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const selectedUnitText = selectedUnitIds
        .map((id) => {
          const u = fleetUnits.find((item) => item.id === id);
          return u ? `${u.internal_code} ${u.brand_model} (${u.license_plate})` : null;
        })
        .filter(Boolean)
        .join(' + ');
      const extraEq = [selectedUnitText, customEquipment.trim()]
        .filter(Boolean)
        .join(' · ');

      const res = await workerFetch('/api/worker/portal', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeShift.id,
          clock_out: closeTime,
          break_minutes: Number(closeBreak) || 0,
          notes: closeNotes || activeShift.notes,
          used_unit_ids:
            selectedUnitIds.length > 0 ? selectedUnitIds : activeShift.used_unit_ids,
          used_equipment: extraEq || activeShift.used_equipment,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al cerrar la jornada.');

      setSuccessMsg(
        `Jornada cerrada correctamente (${formatNumber(json.worked_hours ?? 0, 2)} h).`,
      );
      setCloseNotes('');
      setShowSwitchRolePanel(false);
      await loadWorkerPortal();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwitchRoleMidShift(e: React.FormEvent) {
    e.preventDefault();
    if (!activeShift) return;
    const targetRole = switchRole || worker.role_type;
    const nextZone = switchZone.trim() || activeShift.work_zone || activeShift.work_center;
    if (settings.presence.require_zone_and_equipment && !nextZone) {
      setErrorMsg('Indica la zona de trabajo para el nuevo puesto.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const targetRoleLabel = getWorkerRoleLabel(targetRole, allRoles);
      const prevRoleLabel = getWorkerRoleLabel(
        activeShift.role_performed || worker.role_type,
        allRoles,
      );
      const closeNoteFinal = activeShift.notes
        ? `${activeShift.notes} · Cambio a ${targetRoleLabel} a las ${switchTime}`
        : `Tramo ${prevRoleLabel} cerrado por cambio a ${targetRoleLabel}`;

      // 1. Close current active segment at switchTime
      const closeRes = await workerFetch('/api/worker/portal', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeShift.id,
          clock_out: switchTime,
          break_minutes: Number(switchBreak) || 0,
          notes: closeNoteFinal,
        }),
      });
      const closeJson = await closeRes.json();
      if (!closeRes.ok) {
        throw new Error(closeJson.error || 'No se pudo cerrar el tramo actual.');
      }

      // 2. Open immediate follow-up segment on the same date with the new role
      const eqValue =
        switchEquipment.trim() ||
        (settings.presence.require_zone_and_equipment
          ? activeShift.used_equipment || `Cambio de puesto (${targetRoleLabel})`
          : '');

      const openRes = await workerFetch('/api/worker/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          work_date: activeShift.work_date,
          role_performed: targetRole,
          labor: switchLabor,
          work_center: activeShift.work_center,
          work_zone: nextZone,
          used_unit_ids: [],
          used_equipment: eqValue,
          shift_label: activeShift.shift_label,
          clock_in: switchTime,
          clock_out: null,
          break_minutes: 0,
          status: 'en_jornada',
          notes:
            switchNotes.trim() ||
            `Cambio de puesto desde ${prevRoleLabel} a las ${switchTime}`,
        }),
      });
      const openJson = await openRes.json();
      if (!openRes.ok) {
        throw new Error(
          openJson.error ||
            'Se cerró el tramo anterior, pero no se pudo abrir el nuevo puesto.',
        );
      }

      setShowSwitchRolePanel(false);
      setSwitchNotes('');
      setRolePerformed(targetRole);
      setSuccessMsg(
        `Tramo anterior cerrado (${formatNumber(
          closeJson.worked_hours ?? 0,
          2,
        )} h) y nuevo tramo iniciado como ${targetRoleLabel} desde las ${switchTime}.`,
      );
      await loadWorkerPortal();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al cambiar de puesto');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-24 md:pb-10">
      {/* Top Bar: Company Logo + Company Name & Worker Identity */}
      <header className="md:sticky md:top-0 z-30 bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo
              src={settings.app_config?.logo_url}
              alt={settings.app_config?.app_name || 'MINETRACE'}
              className="h-8 w-auto max-w-[56px] object-contain shrink-0"
            />
            <div className="h-11 w-8 rounded-lg border border-slate-700 bg-amber-600 font-display font-bold text-xs text-white overflow-hidden flex items-center justify-center shrink-0">
              {worker.photo_url ? (
                <img
                  src={worker.photo_url}
                  alt={`Foto carnet de ${worker.full_name}`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                getWorkerInitials(worker.full_name)
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] truncate">
                <BrandWordmark name={settings.app_config?.app_name} theme="dark" className="text-xs shrink-0" />
                <span className="text-slate-600" aria-hidden="true">·</span>
                {settings.general.company_logo_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={settings.general.company_logo_url}
                    alt={settings.general.company_name}
                    referrerPolicy="no-referrer"
                    className="h-3.5 w-auto max-w-[24px] object-contain rounded-xs bg-white px-0.5 shrink-0"
                  />
                )}
                <span className="font-medium text-slate-300 truncate">{settings.general.company_name}</span>
              </div>
              <h1 className="font-display text-sm sm:text-base font-bold tracking-tight truncate leading-tight">
                {worker.full_name}
              </h1>
              <p className="text-[11px] text-slate-400 truncate">
                <span className="font-mono">{worker.employee_code}</span>
                <span aria-hidden="true"> · </span>
                <span>{getWorkerRoleLabel(worker.role_type, allRoles)}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-block font-mono text-xs text-slate-300 tabular-nums mr-1">
              {liveTime}
            </span>
            <button
              type="button"
              onClick={refreshPortalAndDirectory}
              disabled={refreshing}
              aria-label="Sincronizar datos"
              className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Sincronizar</span>
            </button>
            <button
              type="button"
              onClick={handleWorkerLogout}
              className="hidden md:inline-flex items-center gap-1.5 min-h-[40px] px-3.5 text-xs font-semibold bg-white text-slate-900 hover:bg-slate-100 rounded-xl transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5">
        {/* Global Feedback Banners */}
        {errorMsg && (
          <div
            role="alert"
            className="p-4 text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-2xl flex items-start justify-between gap-3"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              aria-label="Cerrar aviso"
              className="text-red-500 hover:text-red-700 shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {successMsg && (
          <div className="p-4 text-sm font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{successMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMsg('')}
              aria-label="Cerrar aviso"
              className="text-emerald-700 hover:text-emerald-900 shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* =============================================================== */}
        {/* TAB 1 (MOBILE) & PRIMARY SECTION (DESKTOP): FICHAR / JORNADA    */}
        {/* =============================================================== */}
        <div className={`${mobileTab === 'fichar' ? 'block' : 'hidden md:block'} space-y-5`}>
          {/* Active Open Shift Quick Clock-Out Card */}
          {activeShift && (
            <section className="bg-amber-50 border border-amber-300 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
                    <span>Jornada en curso</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-700 mt-1">
                    Entrada{' '}
                    <span className="font-mono font-semibold tabular-nums">
                      {activeShift.clock_in}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-semibold text-amber-900">
                      {getWorkerRoleLabel(
                        activeShift.role_performed || worker.role_type,
                        allRoles,
                      )}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{activeShift.work_zone || activeShift.work_center}</span>
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Equipo: {formatLogEquipment(activeShift, fleetUnits)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[11px] text-amber-800 font-medium">Estimado</div>
                  <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {formatNumber(
                      calcPreviewHours(activeShift.clock_in, closeTime, Number(closeBreak)),
                      2,
                    )}{' '}
                    h
                  </div>
                </div>
              </div>

              {/* Action Mode Switcher: Close Shift vs Switch Role Same Day */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-amber-100/80 rounded-xl">
                <button
                  type="button"
                  onClick={() => setShowSwitchRolePanel(false)}
                  className={`min-h-[42px] px-3 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors ${
                    !showSwitchRolePanel
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-amber-950/70 hover:text-slate-900'
                  }`}
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Cerrar Jornada</span>
                </button>
                <button
                  type="button"
                  onClick={openSwitchRolePanel}
                  className={`min-h-[42px] px-3 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors ${
                    showSwitchRolePanel
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-amber-950/70 hover:text-slate-900'
                  }`}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Cambiar de Puesto</span>
                </button>
              </div>

              {!showSwitchRolePanel ? (
                <form onSubmit={handleCloseActiveShift} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-4">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">Hora Salida</label>
                        <button
                          type="button"
                          onClick={() => setCloseTime(liveTime)}
                          className="text-xs font-semibold text-amber-700 hover:text-amber-800 px-1.5 py-0.5"
                        >
                          Usar ahora ({liveTime})
                        </button>
                      </div>
                      <input
                        required
                        type="time"
                        value={closeTime}
                        onChange={(e) => setCloseTime(e.target.value)}
                        className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-amber-300 bg-white rounded-xl font-mono"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Pausa (min)
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        max="240"
                        value={closeBreak}
                        onChange={(e) => setCloseBreak(e.target.value)}
                        className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-amber-300 bg-white rounded-xl font-mono"
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Observaciones de salida
                      </label>
                      <input
                        value={closeNotes}
                        onChange={(e) => setCloseNotes(e.target.value)}
                        placeholder="Trabajos realizados o incidencias..."
                        className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-amber-300 bg-white rounded-xl"
                      />
                    </div>
                  </div>

                  {/* Quick Pause Presets */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <span className="text-xs text-slate-600 shrink-0 mr-1">Pausa rápida:</span>
                    {PAUSE_PRESETS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setCloseBreak(String(mins))}
                        className={`min-h-[36px] px-3 text-xs font-mono font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                          closeBreak === String(mins)
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-amber-300 text-slate-700'
                        }`}
                      >
                        {mins} min
                      </button>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto h-12 px-6 inline-flex items-center justify-center gap-2 text-sm font-semibold bg-slate-900 text-white rounded-xl hover:bg-slate-800 active:scale-[0.99] transition-all whitespace-nowrap disabled:opacity-60"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{submitting ? 'Cerrando...' : 'Finalizar y Cerrar Jornada'}</span>
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={handleSwitchRoleMidShift}
                  className="space-y-3.5 bg-white border border-amber-200 rounded-xl p-4"
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Cambio de puesto en el mismo día
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Cerraremos tu tramo actual como{' '}
                      <span className="font-medium text-slate-700">
                        {getWorkerRoleLabel(
                          activeShift.role_performed || worker.role_type,
                          allRoles,
                        )}
                      </span>{' '}
                      y abriremos el nuevo tramo de forma continua.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Nuevo puesto a realizar
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {activeRoles.map((role) => {
                        const selected = switchRole === role.code;
                        return (
                          <button
                            key={role.code}
                            type="button"
                            onClick={() => setSwitchRole(role.code)}
                            className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-xl border text-left transition-colors ${
                              selected
                                ? 'border-amber-600 bg-amber-50 text-amber-950'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {role.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-4">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">
                          Hora del cambio
                        </label>
                        <button
                          type="button"
                          onClick={() => setSwitchTime(liveTime)}
                          className="text-xs font-semibold text-amber-700 hover:text-amber-800"
                        >
                          Ahora ({liveTime})
                        </button>
                      </div>
                      <input
                        required
                        type="time"
                        value={switchTime}
                        onChange={(e) => setSwitchTime(e.target.value)}
                        className="w-full min-h-[48px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-xl font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Pausa tramo anterior (min)
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        max="240"
                        value={switchBreak}
                        onChange={(e) => setSwitchBreak(e.target.value)}
                        className="w-full min-h-[48px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-xl font-mono"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Zona para el nuevo puesto
                      </label>
                      <input
                        required
                        value={switchZone}
                        onChange={(e) => setSwitchZone(e.target.value)}
                        list="worker-switch-zones"
                        placeholder="Zona de trabajo..."
                        className="w-full min-h-[48px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-xl"
                      />
                      <datalist id="worker-switch-zones">
                        {settings.general.work_zones.map((z) => (
                          <option key={z} value={z} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Equipo / Vehículo en nuevo puesto
                      </label>
                      <input
                        value={switchEquipment}
                        onChange={(e) => setSwitchEquipment(e.target.value)}
                        placeholder="Ej: CAM-02 Volvo FMX o Criba S3..."
                        className="w-full min-h-[48px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nota del cambio (opcional)
                      </label>
                      <input
                        value={switchNotes}
                        onChange={(e) => setSwitchNotes(e.target.value)}
                        placeholder="Motivo o tarea del segundo puesto..."
                        className="w-full min-h-[48px] px-3 py-2 text-base sm:text-sm border border-slate-200 rounded-xl"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto h-12 px-6 inline-flex items-center justify-center gap-2 text-sm font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 active:scale-[0.99] transition-all whitespace-nowrap disabled:opacity-60"
                  >
                    <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {submitting
                        ? 'Cambiando puesto...'
                        : 'Cerrar Tramo y Cambiar de Puesto'}
                    </span>
                  </button>
                </form>
              )}
            </section>
          )}

          {/* Today's Multi-Segment / Multi-Role Summary Card */}
          {todayLogs.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden space-y-3">
              <div className="bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-white">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-white">
                    Jornada de Hoy ({formatDateEs(todayIso)})
                  </h2>
                  <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
                    {todayLogs.length}{' '}
                    {todayLogs.length === 1 ? 'tramo registrado' : 'tramos registrados'} ·{' '}
                    {todayUniqueRoles.length}{' '}
                    {todayUniqueRoles.length === 1 ? 'puesto' : 'puestos distintos'} · Total hoy:{' '}
                    <span className="font-mono font-semibold text-amber-400">
                      {formatNumber(todayTotalHours, 2)} h
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={prepareAdditionalTodaySegment}
                  className="min-h-[44px] px-3.5 inline-flex items-center justify-center gap-1.5 text-xs font-bold bg-amber-400 text-slate-950 hover:bg-amber-300 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Plus className="h-4 w-4 text-slate-950" aria-hidden="true" />
                  <span>Añadir otro puesto hoy</span>
                </button>
              </div>

              <div className="divide-y divide-slate-100 px-4 sm:px-5 pb-3">
                {todayLogs.map((seg, idx) => (
                  <div
                    key={seg.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        <span className="font-mono text-slate-500 mr-1.5">#{idx + 1}</span>
                        <span>
                          {getWorkerRoleLabel(
                            seg.role_performed || worker.role_type,
                            allRoles,
                          )}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        <span className="font-mono tabular-nums">
                          {seg.clock_in} – {seg.clock_out ?? 'En curso'}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>{seg.work_zone || seg.work_center}</span>
                      </div>
                    </div>
                    <span
                      className={`font-mono text-xs sm:text-sm font-bold tabular-nums shrink-0 ${
                        seg.status === 'en_jornada' ? 'text-amber-700' : 'text-slate-900'
                      }`}
                    >
                      {seg.status === 'en_jornada'
                        ? 'En curso'
                        : `${formatNumber(seg.worked_hours, 2)} h`}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Main Shift Entry Form */}
          <section
            id="worker-shift-form"
            className="bg-white border border-slate-200 rounded-2xl overflow-hidden space-y-6"
          >
            {/* Header & Mode Switch */}
            <div className="bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white">
                  Registrar Jornada o Tramo
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                  Indica tu puesto, zona trabajada y horario. Puedes registrar varios puestos en el mismo día.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:inline-flex gap-1 p-1 bg-slate-800/80 border border-slate-700 rounded-xl w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setMode('completado')}
                  className={`min-h-[44px] sm:min-h-[38px] px-3.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                    mode === 'completado'
                      ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Parte Completo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('en_jornada');
                    setClockIn(liveTime);
                  }}
                  className={`min-h-[44px] sm:min-h-[38px] px-3.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                    mode === 'en_jornada'
                      ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Fichar Entrada
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmitShift} className="px-4 sm:px-6 pb-6 space-y-6">
              {/* Step 1: Role & Work Zone */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 space-y-3">
                  <label className="block text-sm font-semibold text-slate-900">
                    1. Puesto desempeñado
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {activeRoles.map((opt) => {
                      const active = rolePerformed === opt.code;
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          onClick={() => setRolePerformed(opt.code)}
                          className={`min-h-[48px] px-3.5 py-2 text-sm font-semibold rounded-xl border text-left transition-colors active:scale-[0.99] ${
                            active
                              ? 'border-amber-600 bg-amber-50 text-amber-950'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-1">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Centro de trabajo
                    </label>
                    <select
                      value={workCenter}
                      onChange={(e) => setWorkCenter(e.target.value)}
                      className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-slate-200 rounded-xl bg-white"
                    >
                      {Array.from(
                        new Set([worker.work_center, ...settings.general.work_centers]),
                      ).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="lg:col-span-7 space-y-3">
                  <label className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
                    <span>2. Zona trabajada</span>
                  </label>

                  {/* Tap-to-Select Work Zones */}
                  <div className="flex flex-wrap gap-2">
                    {settings.general.work_zones.map((z) => {
                      const active = workZone === z;
                      return (
                        <button
                          key={z}
                          type="button"
                          onClick={() => setWorkZone(z)}
                          className={`min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-medium rounded-xl border transition-colors active:scale-[0.98] ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {z}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    required
                    value={workZone}
                    onChange={(e) => setWorkZone(e.target.value)}
                    placeholder="O escribe otra zona, banco o ruta..."
                    className="w-full min-h-[48px] px-3.5 py-2.5 text-base sm:text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              {/* Step 2: Machinery & Vehicles Used */}
              <div className="pt-5 border-t border-slate-100 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Truck className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
                    <span>3. Maquinaria o vehículos usados</span>
                  </label>
                  <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
                    {selectedUnitIds.length} seleccionados
                  </span>
                </div>

                {/* Quick Fleet Category Filter */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {(
                    [
                      { id: 'todos', label: 'Todos' },
                      { id: 'maquinaria', label: 'Maquinaria' },
                      { id: 'camion', label: 'Camiones' },
                      { id: 'vehiculos', label: 'Furgonetas / Coches' },
                      { id: 'externos', label: 'Alquiler / Contrata' },
                    ] as { id: FleetQuickFilter; label: string }[]
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFleetFilter(f.id)}
                      className={`min-h-[40px] px-3.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 transition-colors ${
                        fleetFilter === f.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Large Tappable Machine/Vehicle Rows */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {filteredFleetUnits.map((unit) => {
                    const active = selectedUnitIds.includes(unit.id);
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => toggleUnit(unit.id)}
                        className={`min-h-[60px] flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors active:scale-[0.99] ${
                          active
                            ? 'border-amber-600 bg-amber-50 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">
                            <span className="font-mono text-amber-800">{unit.internal_code}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{unit.brand_model}</span>
                          </div>
                          <div className="text-xs text-slate-500 font-mono truncate mt-0.5">
                            {CATEGORY_LABELS[unit.category]} · {unit.license_plate}
                          </div>
                        </div>
                        <span
                          className={`h-6 w-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                            active
                              ? 'bg-amber-600 border-amber-600 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {active && <Check className="h-4 w-4" aria-hidden="true" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Fixed Plant Equipment */}
                <div className="space-y-2 pt-1">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Wrench className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <span>Equipos fijos de planta o maquinaria adicional</span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {settings.machinery.plant_equipment_presets.map((eq) => (
                      <button
                        key={eq}
                        type="button"
                        onClick={() => appendPlantPreset(eq)}
                        className="min-h-[40px] px-3 text-xs font-medium rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 active:scale-[0.98]"
                      >
                        + {eq}
                      </button>
                    ))}
                  </div>
                  <input
                    value={customEquipment}
                    onChange={(e) => setCustomEquipment(e.target.value)}
                    placeholder="Ej: Machacadora Primaria Metso C120, Criba S3..."
                    className="w-full min-h-[48px] px-3.5 py-2.5 text-base sm:text-sm border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              {/* Step 3: Date, Schedule & Worked Hours */}
              <div className="pt-5 border-t border-slate-100 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    4. Fecha, horario y horas
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setWorkDate(todayIso)}
                      className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg transition-colors ${
                        workDate === todayIso
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      Hoy
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorkDate(yesterdayIso)}
                      className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg transition-colors ${
                        workDate === yesterdayIso
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      Ayer
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Fecha
                    </label>
                    <input
                      required
                      type="date"
                      value={workDate}
                      onChange={(e) => setWorkDate(e.target.value)}
                      className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-slate-200 rounded-xl font-mono bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Turno
                    </label>
                    <select
                      value={shiftLabel}
                      onChange={(e) => setShiftLabel(e.target.value)}
                      className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-slate-200 rounded-xl bg-white"
                    >
                      {Array.from(
                        new Set([worker.scheduled_shift, ...settings.machinery.default_shifts]),
                      ).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-slate-700">Hora Entrada</label>
                      <button
                        type="button"
                        onClick={() => setClockIn(liveTime)}
                        className="text-xs font-semibold text-amber-700 hover:text-amber-800"
                      >
                        Ahora ({liveTime})
                      </button>
                    </div>
                    <input
                      required
                      type="time"
                      value={clockIn}
                      onChange={(e) => setClockIn(e.target.value)}
                      className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-slate-200 rounded-xl font-mono bg-white"
                    />
                  </div>

                  {mode === 'completado' && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-slate-700">Hora Salida</label>
                        <button
                          type="button"
                          onClick={() => setClockOut(liveTime)}
                          className="text-xs font-semibold text-amber-700 hover:text-amber-800"
                        >
                          Ahora ({liveTime})
                        </button>
                      </div>
                      <input
                        required
                        type="time"
                        value={clockOut}
                        onChange={(e) => setClockOut(e.target.value)}
                        className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-slate-200 rounded-xl font-mono bg-white"
                      />
                    </div>
                  )}
                </div>

                {mode === 'completado' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        Pausa / Descanso (min)
                      </label>
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                        {PAUSE_PRESETS.map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => setBreakMinutes(String(mins))}
                            className={`min-h-[40px] px-3 text-xs font-mono font-semibold rounded-xl whitespace-nowrap shrink-0 transition-colors ${
                              breakMinutes === String(mins)
                                ? 'bg-slate-900 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {mins}m
                          </button>
                        ))}
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          max="240"
                          value={breakMinutes}
                          onChange={(e) => setBreakMinutes(e.target.value)}
                          aria-label="Minutos de pausa"
                          className="w-20 min-h-[40px] px-2.5 text-base sm:text-sm border border-slate-200 rounded-xl font-mono text-center shrink-0"
                        />
                      </div>
                    </div>

                    {settings.presence.allow_worker_manual_hours && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                          Horas realizadas (opcional si difiere)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.25"
                          min="0"
                          max="24"
                          value={manualHours}
                          onChange={(e) => setManualHours(e.target.value)}
                          placeholder={`${formatNumber(autoHours, 2)} h calculadas`}
                          className="w-full min-h-[48px] px-3.5 py-2 text-base sm:text-sm border border-slate-200 rounded-xl font-mono bg-white"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Observaciones / Parte de trabajo
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Detalle breve de trabajos, viajes o incidencias..."
                    className="w-full min-h-[48px] px-3.5 py-2.5 text-base sm:text-sm border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              {/* Final Summary & Primary CTA */}
              <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                {mode === 'completado' ? (
                  <div className="flex items-baseline justify-between sm:justify-start gap-3">
                    <span className="text-xs font-medium text-slate-500">
                      Cómputo neto de jornada
                    </span>
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {formatNumber(displayedHours, 2)} h
                    </span>
                  </div>
                ) : (
                  <div className="text-xs text-slate-600">
                    Se registrará tu entrada a las{' '}
                    <span className="font-mono font-semibold text-slate-900">{clockIn}</span> para
                    cerrarla al terminar.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto h-12 px-6 inline-flex items-center justify-center gap-2 text-sm font-semibold bg-amber-600 text-white rounded-xl hover:bg-amber-700 active:scale-[0.99] transition-all whitespace-nowrap disabled:opacity-60"
                >
                  {mode === 'en_jornada' ? (
                    <>
                      <LogIn className="h-4 w-4" aria-hidden="true" />
                      <span>{submitting ? 'Fichando...' : 'Fichar Entrada Ahora'}</span>
                    </>
                  ) : (
                    <>
                      <UserCheck className="h-4 w-4" aria-hidden="true" />
                      <span>{submitting ? 'Guardando...' : 'Guardar Parte y Horas'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>

        {/* =============================================================== */}
        {/* TAB 2 (MOBILE) & HISTORY SECTION (DESKTOP): MI HISTORIAL        */}
        {/* =============================================================== */}
        <section
          className={`${mobileTab === 'historial' ? 'block' : 'hidden md:block'} space-y-4`}
        >
          {/* Compact 2-Column Mobile Stat Summary */}
          <div className="grid grid-cols-2 gap-3 md:hidden">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">Horas acumuladas</div>
              <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {formatNumber(totalWorkerHours, 2)} h
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">Partes guardados</div>
              <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {logs.length}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white">
              <div>
                <h2 className="text-base font-bold text-white">Mi Historial de Jornadas</h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Registro exclusivo de {worker.full_name} · {formatNumber(totalWorkerHours, 2)} h
                  en {logs.length} partes
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-800/80 border border-slate-700 rounded-xl self-start">
                {(
                  [
                    { id: 'todos', label: 'Todos' },
                    { id: 'completado', label: `Cerrados (${completedCount})` },
                    { id: 'en_jornada', label: 'En curso' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setHistoryFilter(item.id)}
                    className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                      historyFilter === item.id
                        ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Mobile Card Feed (Zero Horizontal Scroll on Smartphones) */}
            <div className="divide-y divide-slate-100 md:hidden">
              {filteredLogs.length === 0 ? (
                <div className="py-10 px-4 text-center text-sm text-slate-500">
                  No hay jornadas registradas con este filtro.
                </div>
              ) : (
                filteredLogs.map((log) => {
                  const segInfo = logDaySegmentMap.get(log.id);
                  return (
                    <article key={log.id} className="p-4 space-y-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="text-sm font-bold text-slate-900">
                          {formatDateEs(log.work_date)}
                          <span className="font-normal text-slate-400" aria-hidden="true">
                            {' '}
                            ·{' '}
                          </span>
                          <span className="font-medium text-slate-700">
                            {getWorkerRoleLabel(
                              log.role_performed || worker.role_type,
                              allRoles,
                            )}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-sm font-bold tabular-nums whitespace-nowrap ${
                            log.status === 'en_jornada' ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {log.status === 'en_jornada'
                            ? 'En curso'
                            : `${formatNumber(log.worked_hours, 2)} h`}
                        </span>
                      </div>

                      {segInfo && segInfo.count > 1 && (
                        <div className="text-[11px] font-medium text-amber-700 tabular-nums">
                          Tramo {segInfo.index}/{segInfo.count}
                          {segInfo.uniqueRolesCount > 1
                            ? ` · ${segInfo.uniqueRolesCount} puestos ese día`
                            : ''}{' '}
                          · Total día: {formatNumber(segInfo.dayTotalHours, 2)} h
                        </div>
                      )}

                      <div className="text-xs text-slate-600 font-mono tabular-nums">
                        {log.clock_in} – {log.clock_out ?? 'Abierta'}
                        {log.break_minutes > 0 ? ` · Pausa ${log.break_minutes} min` : ''}
                      </div>

                      <div className="text-xs text-slate-800">
                        <span className="font-semibold">Zona:</span>{' '}
                        {log.work_zone || log.work_center}
                      </div>

                      <div className="text-xs text-slate-600">
                        <span className="font-semibold text-slate-700">Equipo:</span>{' '}
                        {formatLogEquipment(log, fleetUnits)}
                      </div>

                      {log.notes && (
                        <p className="text-xs text-slate-500 pt-0.5">{log.notes}</p>
                      )}
                    </article>
                  );
                })
              )}
            </div>

            {/* Desktop Full Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Puesto</th>
                    <th className="py-3 px-4">Zona Trabajada</th>
                    <th className="py-3 px-4">Maquinaria / Vehículo</th>
                    <th className="py-3 px-4 text-right">Horario</th>
                    <th className="py-3 px-4 text-right">Horas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                        Todavía no hay fichajes registrados con este filtro.
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((log) => {
                      const segInfo = logDaySegmentMap.get(log.id);
                      return (
                        <tr key={log.id} className="odd:bg-white even:bg-amber-50/60 hover:bg-amber-100/40 transition-colors">
                          <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            <div>{formatDateEs(log.work_date)}</div>
                            {segInfo && segInfo.count > 1 && (
                              <div className="font-sans text-[11px] text-amber-700 mt-0.5">
                                Tramo {segInfo.index}/{segInfo.count}
                                {segInfo.uniqueRolesCount > 1
                                  ? ` · ${segInfo.uniqueRolesCount} puestos`
                                  : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-800 whitespace-nowrap">
                            {getWorkerRoleLabel(
                              log.role_performed || worker.role_type,
                              allRoles,
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            <div className="font-medium text-slate-900">
                              {log.work_zone || log.work_center}
                            </div>
                            <div className="text-slate-400">{log.work_center}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            <div>{formatLogEquipment(log, fleetUnits)}</div>
                            {log.notes && (
                              <div className="text-slate-400 mt-0.5">{log.notes}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                            {log.clock_in} – {log.clock_out ?? 'En curso'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {log.status === 'en_jornada'
                              ? 'En jornada'
                              : `${formatNumber(log.worked_hours, 2)} h`}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* =============================================================== */}
        {/* TAB 3 (MOBILE ONLY): MI FICHA Y SESIÓN                          */}
        {/* =============================================================== */}
        <section
          className={`${mobileTab === 'perfil' ? 'block md:hidden' : 'hidden'} space-y-4`}
        >
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            {/* Digital Worker ID Card (Carnet de Operario 3:4) */}
            <div className="flex items-center gap-4 pb-4 border-b border-slate-100">
              <div className="h-28 w-[84px] rounded-xl border-2 border-slate-200 bg-slate-900 text-white font-display font-bold text-xl overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
                {worker.photo_url ? (
                  <img
                    src={worker.photo_url}
                    alt={`Foto carnet de ${worker.full_name}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  getWorkerInitials(worker.full_name)
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5">
                  <BrandLogo
                    src={settings.app_config?.logo_url}
                    alt={settings.app_config?.app_name || 'MINETRACE'}
                    className="h-5 w-auto max-w-[44px] object-contain shrink-0"
                  />
                  <BrandWordmark
                    name={settings.app_config?.app_name}
                    theme="light"
                    className="text-xs shrink-0"
                  />
                </div>
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {worker.full_name}
                </h2>
                <p className="text-xs font-mono text-slate-600">
                  {worker.employee_code} · {getWorkerRoleLabel(worker.role_type, allRoles)}
                </p>
                <p className="text-[11px] text-slate-500">
                  {worker.photo_url
                    ? 'Credencial con foto carnet verificada'
                    : 'Foto carnet gestionada por Administración'}
                </p>
              </div>
            </div>

            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-3 flex items-center justify-between gap-3">
                <dt className="text-slate-500">Centro habitual</dt>
                <dd className="font-medium text-slate-900 text-right">{worker.work_center}</dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <dt className="text-slate-500">Turno asignado</dt>
                <dd className="font-medium text-slate-900 text-right">{worker.scheduled_shift}</dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <dt className="text-slate-500">Estado actual</dt>
                <dd
                  className={`font-semibold text-right ${
                    activeShift ? 'text-amber-700' : 'text-slate-900'
                  }`}
                >
                  {activeShift ? `En jornada desde ${activeShift.clock_in}` : 'Sin turno abierto'}
                </dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <dt className="text-slate-500">Total acumulado</dt>
                <dd className="font-mono font-bold text-slate-900 tabular-nums">
                  {formatNumber(totalWorkerHours, 2)} h ({logs.length} partes)
                </dd>
              </div>
            </dl>

            <div className="pt-2 space-y-2.5">
              <button
                type="button"
                onClick={refreshPortalAndDirectory}
                disabled={refreshing}
                className="w-full h-12 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{refreshing ? 'Sincronizando...' : 'Sincronizar Datos'}</span>
              </button>

              <button
                type="button"
                onClick={handleWorkerLogout}
                className="w-full h-12 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Cerrar Sesión Personal</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="max-w-7xl mx-auto px-4 sm:px-6 pt-2 pb-4 flex justify-end">
        <span className="text-xs font-mono text-slate-500">{DEFAULT_APP_VERSION}</span>
      </footer>

      {/* Fixed Mobile Bottom Navigation Bar (Natural Thumb Zone, <= 8% viewport height) */}
      <nav
        aria-label="Navegación móvil del trabajador"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-3 h-16 items-center">
          <button
            type="button"
            onClick={() => setMobileTab('fichar')}
            className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
              mobileTab === 'fichar' ? 'text-amber-600' : 'text-slate-500'
            }`}
          >
            <ClipboardClock className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-semibold leading-none">
              {activeShift ? 'En Jornada' : 'Fichar'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('historial')}
            className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
              mobileTab === 'historial' ? 'text-amber-600' : 'text-slate-500'
            }`}
          >
            <History className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-semibold leading-none">
              Historial ({logs.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('perfil')}
            className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
              mobileTab === 'perfil' ? 'text-amber-600' : 'text-slate-500'
            }`}
          >
            <User className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-semibold leading-none">Mi Ficha</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
