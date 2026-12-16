'use client';

import { useEffect, useState } from 'react';
import {
  Briefcase,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ClipboardClock,
  Copy,
  Database,
  Download,
  Factory,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  Shield,
  Sliders,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AppUser,
  AppUserRole,
  ErpSettings,
  ErpSnapshot,
  ModulePermissions,
  SmtpEncryption,
  Worker,
  WorkerRole,
  WorkerRoleConfig,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { getConfiguredWorkerRoles, getWorkerRoleLabel } from '@/lib/format';
import { APP_USER_ROLES, canViewSection } from '@/lib/permissions';
import { processAppLogoImage, processWorkerCarnetPhoto } from '@/lib/image-upload';
import { sanitizeRoleCode } from '@/lib/validation';
import {
  AdminFleetRecordsPanel,
  AdminInventoryRecordsPanel,
  AdminMachineryRecordsPanel,
  AdminPresenceRecordsPanel,
} from '@/components/admin/AdminSectionEditors';
import { AccessControlEditor } from '@/components/admin/AccessControlEditor';
import { BrandLogo, BrandWordmark } from '@/components/BrandMark';
import { PdfExportButton } from '@/components/PdfExportButton';
import { DEFAULT_APP_LOGO_URL } from '@/lib/brand';
import { downloadErpPdfReport } from '@/lib/pdf-reports';
import { WorkCenterMapBoard } from '@/components/WorkCenterMapBoard';
import { StockpileZoneMapBoard } from '@/components/StockpileZoneMapBoard';
import { CollapsibleSection } from '@/components/CollapsibleSection';

type AdminSectionTab =
  | 'empresa'
  | 'aplicacion'
  | 'maquinaria'
  | 'inventario'
  | 'flota'
  | 'presencia'
  | 'usuarios'
  | 'trabajadores';

interface ServerConnStatus {
  storageEngine: 'mariadb' | 'local-preview';
  sqlEnvConfigured: boolean;
  sqlPasswordSet: boolean;
  smtpEnvConfigured: boolean;
  smtpPasswordSet: boolean;
}

interface SqlTableItem {
  name: string;
  label: string;
  description: string;
  exists: boolean;
  rows: number;
}

interface SqlSchemaStatus {
  ok: boolean;
  storageEngine: 'mariadb' | 'local-preview';
  sqlEnvConfigured: boolean;
  target: {
    host: string;
    port: number;
    database: string;
    user: string;
  };
  tables: SqlTableItem[];
  createdCount?: number;
  seededRows?: number;
  message: string;
}

const APP_ROLE_LABELS: Record<AppUserRole, string> = {
  administrador: 'Administrador (Control Total)',
  gerente: 'Gerente / Jefe de Cantera',
  ingeniero_minas: 'Ingeniero de Minas',
  encargado: 'Encargado de Turno',
  administrativo: 'Administrativo / Báscula',
  taller: 'Jefe de Taller / Flota',
  consulta: 'Consulta (Solo Lectura)',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function StringListEditor({
  label,
  items,
  placeholder,
  onChange,
}: {
  label: string;
  items: string[];
  placeholder: string;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');

  function addItem() {
    const clean = draft.trim();
    if (!clean || items.includes(clean)) return;
    onChange([...items, clean]);
    setDraft('');
  }

  function commitEdit(idx: number) {
    const clean = editingValue.trim();
    if (!clean) {
      setEditingIndex(null);
      return;
    }
    if (items.some((val, i) => i !== idx && val === clean)) {
      setEditingIndex(null);
      return;
    }
    const next = [...items];
    next[idx] = clean;
    onChange(next);
    setEditingIndex(null);
  }

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-700">{label}</label>
      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addItem();
            }
          }}
          placeholder={placeholder}
          className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-md"
        />
        <button
          type="button"
          onClick={addItem}
          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Añadir</span>
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item, idx) =>
          editingIndex === idx ? (
            <span
              key={`${item}-${idx}`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-white border border-amber-400 rounded-md"
            >
              <input
                autoFocus
                value={editingValue}
                onChange={(e) => setEditingValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitEdit(idx);
                  } else if (e.key === 'Escape') {
                    setEditingIndex(null);
                  }
                }}
                className="px-1.5 py-0.5 text-xs text-slate-900 outline-none w-40"
              />
              <button
                type="button"
                onClick={() => commitEdit(idx)}
                className="p-0.5 text-emerald-700 hover:text-emerald-900"
                aria-label="Guardar cambio"
              >
                <Check className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setEditingIndex(null)}
                className="p-0.5 text-slate-400 hover:text-slate-700"
                aria-label="Cancelar edición"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : (
            <span
              key={`${item}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-slate-100 border border-slate-200 text-slate-800 rounded-md"
            >
              <span>{item}</span>
              <button
                type="button"
                onClick={() => {
                  setEditingIndex(idx);
                  setEditingValue(item);
                }}
                className="text-slate-400 hover:text-amber-700"
                aria-label={`Editar ${item}`}
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
                className="text-slate-400 hover:text-red-600"
                aria-label={`Eliminar ${item}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ),
        )}
      </div>
    </div>
  );
}

export function AdminView({
  data,
  onRefresh,
  permissions = { read: true, create: true, modify: true },
}: {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  permissions?: ModulePermissions;
}) {
  const [activeSection, setActiveSection] = useState<AdminSectionTab>('empresa');
  const [focusPermUserId, setFocusPermUserId] = useState<number | null>(null);
  const [settings, setSettings] = useState<ErpSettings>(data.settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // New Worker Role Draft inside Configuración de Empresa
  const [newRoleLabel, setNewRoleLabel] = useState('');
  const [newRoleDescription, setNewRoleDescription] = useState('');

  // Server SQL/SMTP Env Status
  const [connStatus, setConnStatus] = useState<ServerConnStatus | null>(null);
  const [testingSql, setTestingSql] = useState(false);
  const [sqlTestResult, setSqlTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs: number;
  } | null>(null);
  const [sqlSchemaStatus, setSqlSchemaStatus] = useState<SqlSchemaStatus | null>(null);
  const [loadingSqlTables, setLoadingSqlTables] = useState(false);
  const [creatingSqlTables, setCreatingSqlTables] = useState(false);
  const [syncingSqlNow, setSyncingSqlNow] = useState(false);
  const [seedIfEmptyOnCreate, setSeedIfEmptyOnCreate] = useState(true);
  const [sqlSchemaFeedback, setSqlSchemaFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [copiedEnv, setCopiedEnv] = useState(false);

  // App User Creation / Full Edit / Password Reset Modals
  const [showNewUserModal, setShowNewUserModal] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    username: '',
    full_name: '',
    email: '',
    role: 'encargado' as AppUserRole,
    password: '',
  });
  const [editUserTarget, setEditUserTarget] = useState<AppUser | null>(null);
  const [editUserForm, setEditUserForm] = useState({
    username: '',
    full_name: '',
    email: '',
    role: 'encargado' as AppUserRole,
    active: true,
    new_password: '',
  });
  const [resetUserTarget, setResetUserTarget] = useState<AppUser | null>(null);
  const [resetUserPass, setResetUserPass] = useState('');

  // Worker Creation / Full Edit / Photo / PIN Modals
  const [showNewWorkerModal, setShowNewWorkerModal] = useState(false);
  const [newWorkerForm, setNewWorkerForm] = useState({
    employee_code: '',
    full_name: '',
    role_type: 'maquinista' as WorkerRole,
    work_center: data.settings.general.work_centers[0] ?? 'Cantera Norte · Frente Calizo',
    scheduled_shift: '07:00 - 15:00',
    daily_contract_hours: String(data.settings.presence.default_daily_hours ?? 8),
    photo_url: '',
    pin: '',
  });
  const [editWorkerTarget, setEditWorkerTarget] = useState<Worker | null>(null);
  const [editWorkerForm, setEditWorkerForm] = useState({
    employee_code: '',
    full_name: '',
    role_type: 'maquinista' as WorkerRole,
    work_center: '',
    scheduled_shift: '',
    daily_contract_hours: '8',
    photo_url: '',
    active: true,
    status: 'activo' as 'activo' | 'baja' | 'baja_enfermedad' | 'vacaciones',
    new_pin: '',
  });
  const [pinWorkerTarget, setPinWorkerTarget] = useState<Worker | null>(null);
  const [workerNewPin, setWorkerNewPin] = useState('');
  const [photoWorkerTarget, setPhotoWorkerTarget] = useState<Worker | null>(null);
  const [photoDraftUrl, setPhotoDraftUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let mounted = true;
    erpFetch('/api/admin/system-status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (mounted && json) setConnStatus(json as ServerConnStatus);
      })
      .catch(() => {});
    erpFetch('/api/admin/sql-schema', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (mounted && json) setSqlSchemaStatus(json as SqlSchemaStatus);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al guardar configuración');
      setSettings(json as ErpSettings);
      setStatusMsg('Configuración guardada y aplicada en la aplicación.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleTestSqlConnection() {
    setTestingSql(true);
    setSqlTestResult(null);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/admin/system-status', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al probar la conexión');
      setSqlTestResult({
        ok: Boolean(json.ok),
        message: String(json.message || ''),
        latencyMs: Number(json.latencyMs || 0),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al verificar SQL');
    } finally {
      setTestingSql(false);
    }
  }

  async function handleRefreshSqlTables() {
    setLoadingSqlTables(true);
    setSqlSchemaFeedback(null);
    try {
      const res = await erpFetch('/api/admin/sql-schema', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al consultar las tablas SQL');
      setSqlSchemaStatus(json as SqlSchemaStatus);
    } catch (err) {
      setSqlSchemaFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Error al consultar tablas',
      });
    } finally {
      setLoadingSqlTables(false);
    }
  }

  async function handleCreateSqlTables() {
    setCreatingSqlTables(true);
    setSqlSchemaFeedback(null);
    try {
      const res = await erpFetch('/api/admin/sql-schema', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_tables',
          seedIfEmpty: seedIfEmptyOnCreate,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al crear tablas en la base de datos');
      const typed = json as SqlSchemaStatus;
      setSqlSchemaStatus(typed);
      setSqlSchemaFeedback({
        ok: Boolean(typed.ok),
        message: typed.message,
      });
      if (typed.ok) {
        await onRefresh();
      }
    } catch (err) {
      setSqlSchemaFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Error al crear las tablas SQL',
      });
    } finally {
      setCreatingSqlTables(false);
    }
  }

  async function handleSyncSqlNow() {
    setSyncingSqlNow(true);
    setSqlSchemaFeedback(null);
    try {
      const res = await erpFetch('/api/admin/sql-schema', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync_now' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al sincronizar con MariaDB');
      const typed = json as SqlSchemaStatus;
      setSqlSchemaStatus(typed);
      setSqlSchemaFeedback({
        ok: Boolean(typed.ok),
        message: typed.message,
      });
      await onRefresh();
    } catch (err) {
      setSqlSchemaFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Error al sincronizar SQL',
      });
    } finally {
      setSyncingSqlNow(false);
    }
  }

  async function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const dataUrl = await processAppLogoImage(file);
      setSettings((prev) => ({
        ...prev,
        app_config: { ...prev.app_config, logo_url: dataUrl },
      }));
      setStatusMsg(
        'Logotipo de aplicación cargado en vista previa. Pulse "Guardar Configuración" para aplicarlo.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al procesar el logotipo.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleCompanyLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const dataUrl = await processAppLogoImage(file);
      setSettings((prev) => ({
        ...prev,
        general: { ...prev.general, company_logo_url: dataUrl },
      }));
      setStatusMsg(
        'Logotipo de empresa cargado en la plantilla de informes PDF. Pulse "Guardar Configuración" para conservarlo.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al procesar el logotipo de empresa.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleDownloadSamplePdfTemplate() {
    await downloadErpPdfReport({
      settings,
      title: 'Informe de Muestra · Plantilla Oficial de Reportes',
      subtitle: 'Vista de verificación de cabecera de aplicación, identidad de empresa y tabla de datos',
      fileName: 'plantilla_informe_minetrace',
      orientation: 'portrait',
      filters: [
        { label: 'Sección', value: 'Muestra de plantilla corporativa' },
        { label: 'Centros', value: (settings.general.work_centers ?? []).slice(0, 2).join(', ') || 'Todos' },
      ],
      stats: [
        { label: 'Acopios Activos', value: String(data.stockpiles.length) },
        { label: 'Unidades Flota', value: String(data.fleetUnits.length) },
        { label: 'Trabajadores', value: String(data.workers.length) },
      ],
      columns: [
        { header: 'Código', width: 24 },
        { header: 'Concepto / Elemento' },
        { header: 'Ubicación / Zona' },
        { header: 'Existencias', align: 'right', width: 32 },
      ],
      rows: data.stockpiles.slice(0, 5).map((sp) => [
        sp.code,
        `${sp.material_name} (${sp.granulometry})`,
        sp.zone_location,
        `${sp.current_tons.toLocaleString('es-ES')} t`,
      ]),
    });
  }

  async function handleNewWorkerPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const dataUrl = await processWorkerCarnetPhoto(file);
      setNewWorkerForm((prev) => ({ ...prev, photo_url: dataUrl }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al procesar la foto carnet.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleEditWorkerPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const dataUrl = await processWorkerCarnetPhoto(file);
      setPhotoDraftUrl(dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al procesar la foto carnet.');
    } finally {
      e.target.value = '';
    }
  }

  function handleCopyEnvSnippet() {
    const lines = [
      `MARIADB_HOST="${settings.app_config.sql.host}"`,
      `MARIADB_PORT="${settings.app_config.sql.port}"`,
      `MARIADB_DATABASE="${settings.app_config.sql.database}"`,
      `MARIADB_USER="${settings.app_config.sql.user}"`,
      `MARIADB_PASSWORD="<DEFINIR_EN_SERVIDOR>"`,
      `SMTP_HOST="${settings.app_config.smtp.host}"`,
      `SMTP_PORT="${settings.app_config.smtp.port}"`,
      `SMTP_USER="${settings.app_config.smtp.user}"`,
      `SMTP_FROM="${settings.app_config.smtp.from_email}"`,
      `SMTP_PASSWORD="<DEFINIR_EN_SERVIDOR>"`,
    ].join('\n');
    navigator.clipboard
      ?.writeText(lines)
      .then(() => {
        setCopiedEnv(true);
        setTimeout(() => setCopiedEnv(false), 2200);
      })
      .catch(() => {});
  }

  async function handleCreateAppUser(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await erpFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newUserForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al dar de alta usuario');
      setShowNewUserModal(false);
      setNewUserForm({
        username: '',
        full_name: '',
        email: '',
        role: 'encargado',
        password: '',
      });
      setStatusMsg(`Usuario "${json.username}" dado de alta en la aplicación.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateAppUser(
    user: AppUser,
    patch: {
      username?: string;
      full_name?: string;
      email?: string;
      role?: AppUserRole;
      active?: boolean;
      new_password?: string;
    },
  ) {
    setSubmitting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await erpFetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: user.id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al actualizar usuario');
      setStatusMsg(`Usuario "${json.username || user.username}" actualizado.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateWorker(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await erpFetch('/api/admin/workers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newWorkerForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al dar de alta trabajador');
      setShowNewWorkerModal(false);
      setNewWorkerForm({
        employee_code: '',
        full_name: '',
        role_type: 'maquinista',
        work_center:
          data.settings.general.work_centers[0] ?? 'Cantera Norte · Frente Calizo',
        scheduled_shift: '07:00 - 15:00',
        daily_contract_hours: String(data.settings.presence.default_daily_hours ?? 8),
        photo_url: '',
        pin: '',
      });
      setStatusMsg(`Trabajador "${json.full_name}" dado de alta.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateWorker(
    worker: Worker,
    patch: {
      employee_code?: string;
      full_name?: string;
      role_type?: WorkerRole;
      work_center?: string;
      scheduled_shift?: string;
      daily_contract_hours?: number;
      active?: boolean;
      status?: 'activo' | 'baja' | 'baja_enfermedad' | 'vacaciones';
      photo_url?: string;
      new_pin?: string;
      clear_pin?: boolean;
    },
  ) {
    setSubmitting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await erpFetch('/api/admin/workers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: worker.id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al actualizar trabajador');
      setStatusMsg(`Ficha de trabajador "${json.full_name || worker.full_name}" actualizada.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteWorker(worker: Worker) {
    if (!confirm(`¿Está seguro de eliminar permanentemente al trabajador "${worker.full_name}"?`)) return;
    setSubmitting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await erpFetch('/api/admin/workers', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: worker.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Error al eliminar trabajador');
      setStatusMsg(`Trabajador "${worker.full_name}" eliminado.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al eliminar');
    } finally {
      setSubmitting(false);
    }
  }

  const configuredRoles = getConfiguredWorkerRoles(settings.general.worker_roles);
  const activeWorkerRoles = configuredRoles.filter((r) => r.active);
  const activeUsersCount = data.appUsers.filter((u) => u.active).length;
  const activeWorkersCount = data.workers.filter((w) => w.active).length;

  function handleAddWorkerRole() {
    const label = newRoleLabel.trim();
    if (!label) return;
    const baseCode = sanitizeRoleCode(label, 'puesto');
    let code = baseCode;
    let suffix = 2;
    while (configuredRoles.some((r) => r.code === code)) {
      code = `${baseCode}_${suffix}`;
      suffix += 1;
    }
    const nextRole: WorkerRoleConfig = {
      code,
      label,
      description: newRoleDescription.trim() || 'Puesto operativo configurable',
      active: true,
    };
    setSettings((prev) => ({
      ...prev,
      general: {
        ...prev.general,
        worker_roles: [...getConfiguredWorkerRoles(prev.general.worker_roles), nextRole],
      },
    }));
    setNewRoleLabel('');
    setNewRoleDescription('');
  }

  function handleUpdateWorkerRole(code: string, patch: Partial<WorkerRoleConfig>) {
    setSettings((prev) => {
      const current = getConfiguredWorkerRoles(prev.general.worker_roles);
      const next = current.map((r) => (r.code === code ? { ...r, ...patch } : r));
      if (!next.some((r) => r.active)) {
        return prev;
      }
      return {
        ...prev,
        general: {
          ...prev.general,
          worker_roles: next,
        },
      };
    });
  }

  function handleDeleteWorkerRole(code: string) {
    setSettings((prev) => {
      const current = getConfiguredWorkerRoles(prev.general.worker_roles);
      if (current.length <= 1) return prev;
      const next = current.filter((r) => r.code !== code);
      if (!next.some((r) => r.active)) {
        next[0] = { ...next[0], active: true };
      }
      return {
        ...prev,
        general: {
          ...prev.general,
          worker_roles: next,
        },
      };
    });
  }

  const sectionItems: {
    id: AdminSectionTab;
    group: 'config' | 'modulos' | 'accesos';
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'empresa',
      group: 'config',
      label: 'Configuración de Empresa',
      subtitle: 'Logo, datos, turnos y roles',
      icon: Building2,
    },
    {
      id: 'aplicacion',
      group: 'config',
      label: 'Configuración de Aplicación',
      subtitle: 'Conexión SQL MariaDB y SMTP',
      icon: Settings2,
    },
    {
      id: 'maquinaria',
      group: 'modulos',
      label: 'Maquinaria',
      subtitle: 'Costes objetivo y equipos planta',
      icon: Factory,
    },
    {
      id: 'inventario',
      group: 'modulos',
      label: 'Acopios e Inventario',
      subtitle: 'Stock mínimo, m³, densidad y áridos',
      icon: Layers,
    },
    {
      id: 'flota',
      group: 'modulos',
      label: 'Flotas de Vehículos',
      subtitle: 'Preavisos ITV, revisiones y gasóleo',
      icon: Truck,
    },
    {
      id: 'presencia',
      group: 'modulos',
      label: 'Control de Presencia',
      subtitle: 'Jornada, pausas y portal móvil',
      icon: ClipboardClock,
    },
    {
      id: 'usuarios',
      group: 'accesos',
      label: `Usuarios ERP (${activeUsersCount})`,
      subtitle: 'Roles y altas/bajas de acceso',
      icon: Users,
    },
    {
      id: 'trabajadores',
      group: 'accesos',
      label: `Trabajadores (${activeWorkersCount})`,
      subtitle: 'Altas/bajas, foto carnet y PIN',
      icon: UserCheck,
    },
  ];

  const visibleSectionItems = sectionItems.filter((item) =>
    canViewSection(permissions, item.id),
  );
  const effectiveSection: AdminSectionTab | null = visibleSectionItems.some(
    (s) => s.id === activeSection,
  )
    ? activeSection
    : (visibleSectionItems[0]?.id ?? null);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-slate-900 border-l-4 border-amber-500 border border-slate-800 rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-white">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Shield className="h-5 w-5 text-amber-400" aria-hidden="true" />
            <span>Administración General por Secciones</span>
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Configuración independiente por cada módulo del menú lateral, conexión SQL/SMTP, logotipo y control de usuarios y trabajadores
          </p>
        </div>
      </div>

      {/* Feedback Messages */}
      {statusMsg && (
        <div className="p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
            <span>{statusMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMsg('')}
            aria-label="Cerrar mensaje"
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            aria-label="Cerrar error"
            className="text-red-500 hover:text-red-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Split Layout: Wider Left Section Menu matching ERP Sidebar + Expanded Right Content */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Section Navigation */}
        <aside className="w-full lg:w-72 xl:w-80 shrink-0 bg-white border border-slate-200 rounded-lg p-3.5 space-y-4">
          {(
            [
              { id: 'config', title: 'Sistema' },
              { id: 'modulos', title: 'Secciones del Menú' },
              { id: 'accesos', title: 'Control de Acceso' },
            ] as const
          ).map((grp) => {
            const groupItems = visibleSectionItems.filter((item) => item.group === grp.id);
            if (groupItems.length === 0) return null;
            return (
              <div key={grp.id} className="space-y-1">
                <div className="px-2.5 pb-1 text-[11px] font-semibold text-slate-400">
                  {grp.title}
                </div>
                <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
                  {groupItems.map((item) => {
                    const Icon = item.icon;
                    const active = effectiveSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveSection(item.id);
                          setErrorMsg('');
                        }}
                        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-md text-left transition-colors shrink-0 lg:w-full ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-amber-400' : 'text-slate-400'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold whitespace-nowrap truncate">
                            {item.label}
                          </div>
                          <div
                            className={`text-[11px] hidden lg:block truncate ${
                              active ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          >
                            {item.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </aside>

        {/* Active Section Workspace */}
        <div className="w-full flex-1 min-w-0 space-y-5">
          {/* =============================================================== */}
          {/* 1A. CONFIGURACIÓN DE EMPRESA (DATOS, LOGO, TURNOS Y ROLES)      */}
          {/* =============================================================== */}
          {effectiveSection === 'empresa' && (
            <form onSubmit={handleSaveSettings} className="space-y-5">
              {/* Branding, Logo & Corporate Data */}
              <CollapsibleSection
                title="Identidad de Empresa, Logotipo y Datos Corporativos"
                subtitle="El nombre y logotipo de la empresa se muestran en la cabecera de todas las páginas del ERP y del portal móvil de trabajadores"
                icon={<Building2 className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-5"
              >

                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                  <div className="md:col-span-5 space-y-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-900 px-4 py-5 flex items-center gap-3.5 min-h-[96px]">
                      <BrandLogo
                        src={settings.app_config.logo_url}
                        alt={settings.app_config.app_name || 'MINETRACE'}
                        className="h-12 w-auto max-w-[84px] object-contain shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-lg leading-tight truncate">
                          <BrandWordmark name={settings.app_config.app_name} theme="dark" />
                        </div>
                        <div className="text-xs font-medium text-slate-300 truncate mt-0.5">
                          {settings.general.company_name || 'Nombre de la Empresa'}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate mt-0.5">
                          Vista previa de cabecera global
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer transition-colors">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Subir Otro Logo</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleLogoFileChange}
                          className="hidden"
                        />
                      </label>
                      {settings.app_config.logo_url !== DEFAULT_APP_LOGO_URL && (
                        <button
                          type="button"
                          onClick={() =>
                            setSettings({
                              ...settings,
                              app_config: {
                                ...settings.app_config,
                                logo_url: DEFAULT_APP_LOGO_URL,
                              },
                            })
                          }
                          className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100"
                        >
                          Restaurar logo MINETRACE
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Nombre de la Empresa (Cabecera en todas las páginas)
                      </label>
                      <input
                        required
                        value={settings.general.company_name}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            general: {
                              ...settings.general,
                              company_name: e.target.value,
                            },
                          })
                        }
                        placeholder="Ej: Áridos y Canteras del Norte S.L."
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Nombre Corto / Plataforma
                      </label>
                      <input
                        required
                        value={settings.app_config.app_name}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            app_config: {
                              ...settings.app_config,
                              app_name: e.target.value,
                            },
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        CIF / Código Explotación
                      </label>
                      <input
                        value={settings.general.quarry_cif}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            general: { ...settings.general, quarry_cif: e.target.value },
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Dirección Fiscal / Ubicación Explotación
                      </label>
                      <input
                        value={settings.general.address ?? ''}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            general: { ...settings.general, address: e.target.value },
                          })
                        }
                        placeholder="Ej: Ctra. Nacional N-122 Km 44, Polígono Canteras"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Teléfono
                      </label>
                      <input
                        value={settings.general.phone ?? ''}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            general: { ...settings.general, phone: e.target.value },
                          })
                        }
                        placeholder="+34 947 000 000"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Email Corporativo
                      </label>
                      <input
                        type="email"
                        value={settings.general.email ?? ''}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            general: { ...settings.general, email: e.target.value },
                          })
                        }
                        placeholder="administracion@cantera.es"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Sitio Web
                      </label>
                      <input
                        value={settings.general.website ?? ''}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            general: { ...settings.general, website: e.target.value },
                          })
                        }
                        placeholder="https://www.cantera.es"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Company Logo Upload & Live PDF Report Template Preview */}
                <div className="pt-5 border-t border-slate-200 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        Logotipo de Empresa y Plantilla Oficial de Informes PDF
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        En cada PDF descargado aparece el logo y nombre de la aplicación en pequeño arriba, y debajo el nombre y logotipo más grande de su empresa
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-500 text-slate-950 font-semibold rounded-md hover:bg-amber-400 cursor-pointer transition-colors whitespace-nowrap">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {settings.general.company_logo_url
                            ? 'Cambiar Logo Empresa'
                            : 'Subir Logo de Empresa'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleCompanyLogoFileChange}
                          className="hidden"
                        />
                      </label>
                      {settings.general.company_logo_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setSettings({
                              ...settings,
                              general: { ...settings.general, company_logo_url: '' },
                            })
                          }
                          className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap"
                        >
                          Quitar Logo Empresa
                        </button>
                      )}
                      <PdfExportButton
                        onExport={handleDownloadSamplePdfTemplate}
                        label="Descargar PDF de Prueba"
                        theme="light"
                      />
                    </div>
                  </div>

                  {/* Visual Paper Preview of the PDF Template */}
                  <div className="border border-slate-300 rounded-lg bg-white shadow-sm overflow-hidden">
                    {/* Band 1: Small App Header */}
                    <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <BrandLogo
                          src={settings.app_config.logo_url}
                          alt={settings.app_config.app_name || 'MINETRACE'}
                          className="h-5 w-auto max-w-[36px] object-contain shrink-0"
                        />
                        <span className="text-xs leading-none">
                          <BrandWordmark name={settings.app_config.app_name} theme="light" />
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                        Informe ERP · Fecha de emisión automática
                      </span>
                    </div>

                    {/* Band 2: Larger Company Logo & Company Name Below */}
                    <div className="px-5 py-4 border-b-2 border-slate-900 relative">
                      <div className="absolute bottom-0 left-0 h-0.5 w-28 bg-amber-500" />
                      <div className="flex items-center gap-4">
                        {settings.general.company_logo_url ? (
                          <img
                            src={settings.general.company_logo_url}
                            alt={settings.general.company_name || 'Logo empresa'}
                            className="h-14 w-auto max-w-[140px] object-contain shrink-0"
                          />
                        ) : (
                          <div className="h-14 w-14 rounded-md bg-slate-900 text-white flex flex-col items-center justify-center shrink-0 relative overflow-hidden">
                            <span className="absolute top-1.5 inset-x-2 h-0.5 bg-amber-500 rounded-full" />
                            <span className="text-base font-bold tracking-wide mt-0.5">
                              {getInitials(settings.general.company_name || 'EM')}
                            </span>
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-lg font-bold text-slate-900 leading-tight truncate">
                            {settings.general.company_name || 'Nombre de la Empresa'}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 truncate">
                            {[
                              settings.general.quarry_cif ? `CIF: ${settings.general.quarry_cif}` : '',
                              settings.general.address,
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'CIF y dirección corporativa'}
                          </div>
                          {(settings.general.phone || settings.general.email) && (
                            <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                              {[
                                settings.general.phone ? `Tel: ${settings.general.phone}` : '',
                                settings.general.email,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Band 3: Sample Report Content Preview */}
                    <div className="px-5 py-3.5 space-y-2.5 bg-white">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          Título del Informe (Histórico / Listado)
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          Página 1 de 1
                        </span>
                      </div>
                      <div className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-600">
                        Filtros aplicados: Selección múltiple activa (centros, zonas, categorías, fechas...)
                      </div>
                      <div className="grid grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded overflow-hidden text-[10px]">
                        <div className="bg-slate-900 text-white font-semibold px-2.5 py-1.5">Fecha / Código</div>
                        <div className="bg-slate-900 text-white font-semibold px-2.5 py-1.5">Concepto</div>
                        <div className="bg-slate-900 text-white font-semibold px-2.5 py-1.5">Zona / Unidad</div>
                        <div className="bg-slate-900 text-white font-semibold px-2.5 py-1.5 text-right">Total</div>
                        <div className="bg-white px-2.5 py-1.5 font-mono text-slate-600">15/12/2026</div>
                        <div className="bg-white px-2.5 py-1.5 text-slate-800">Registro filtrado #1</div>
                        <div className="bg-white px-2.5 py-1.5 text-slate-600">Frente Calizo</div>
                        <div className="bg-white px-2.5 py-1.5 font-mono text-right text-slate-900">1.120 t</div>
                      </div>
                    </div>
                  </div>
                </div>
              </CollapsibleSection>

              {/* Centers, Zones & Predefined Shifts */}
              <CollapsibleSection
                title="Centros, Zonas y Turnos de Trabajo Predefinidos"
                subtitle="Catálogos operativos compartidos entre el panel ERP, partes de producción y el portal móvil de fichaje"
                icon={<ImageIcon className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-4"
              >

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <StringListEditor
                    label="Centros de Trabajo Activos"
                    items={settings.general.work_centers}
                    placeholder="Ej: Cantera Sur · Sector B"
                    onChange={(work_centers) =>
                      setSettings({
                        ...settings,
                        general: { ...settings.general, work_centers },
                      })
                    }
                  />
                  <StringListEditor
                    label="Zonas de Trabajo (Compartidas con Fichajes)"
                    items={settings.general.work_zones}
                    placeholder="Ej: Frente Calizo Nivel 3"
                    onChange={(work_zones) =>
                      setSettings({
                        ...settings,
                        general: { ...settings.general, work_zones },
                      })
                    }
                  />
                </div>

                <div className="pt-3 border-t border-slate-100">
                  <StringListEditor
                    label="Turnos de Trabajo Predefinidos"
                    items={settings.machinery.default_shifts}
                    placeholder="Ej: Noche (22:00-06:00)"
                    onChange={(default_shifts) =>
                      setSettings({
                        ...settings,
                        machinery: { ...settings.machinery, default_shifts },
                      })
                    }
                  />
                </div>
              </CollapsibleSection>

              {/* Worker Roles / Positions Control */}
              <CollapsibleSection
                title={`Control de Roles y Puestos de Trabajadores (${configuredRoles.length})`}
                subtitle="Edite los puestos existentes o añada nuevos roles operativos. Los trabajadores podrán cambiar de puesto durante la misma jornada desde su portal móvil."
                icon={<Briefcase className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-4"
              >

                <div className="space-y-2.5">
                  {configuredRoles.map((role) => {
                    const isLastActive = role.active && activeWorkerRoles.length <= 1;
                    return (
                      <div
                        key={role.code}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center p-3 border border-slate-200 rounded-md bg-slate-50/70"
                      >
                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                            Nombre del Puesto
                          </label>
                          <input
                            required
                            value={role.label}
                            onChange={(e) =>
                              handleUpdateWorkerRole(role.code, { label: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded bg-white text-slate-900"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-medium text-slate-500 mb-0.5">
                            Descripción operativa
                          </label>
                          <input
                            value={role.description}
                            onChange={(e) =>
                              handleUpdateWorkerRole(role.code, { description: e.target.value })
                            }
                            placeholder="Funciones principales del puesto..."
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white text-slate-700"
                          />
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-2 pt-3 sm:pt-4">
                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={role.active}
                              disabled={isLastActive}
                              onChange={(e) =>
                                handleUpdateWorkerRole(role.code, { active: e.target.checked })
                              }
                              className="accent-amber-600"
                            />
                            <span>Activo</span>
                          </label>
                        </div>
                        <div className="sm:col-span-2 flex items-center justify-between sm:justify-end gap-2 pt-1 sm:pt-4">
                          <span className="font-mono text-[11px] text-slate-400 truncate">
                            {role.code}
                          </span>
                          <button
                            type="button"
                            disabled={configuredRoles.length <= 1}
                            onClick={() => handleDeleteWorkerRole(role.code)}
                            title="Eliminar rol"
                            aria-label={`Eliminar rol ${role.label}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-40 rounded hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add New Worker Role Row */}
                <div className="pt-3 border-t border-slate-100">
                  <div className="text-xs font-medium text-slate-700 mb-2">
                    Añadir Nuevo Puesto / Rol Operativo
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      value={newRoleLabel}
                      onChange={(e) => setNewRoleLabel(e.target.value)}
                      placeholder="Ej: Artillero / Mecánico Taller / Basculista"
                      className="sm:col-span-4 px-3 py-2 text-xs border border-slate-200 rounded-md"
                    />
                    <input
                      value={newRoleDescription}
                      onChange={(e) => setNewRoleDescription(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddWorkerRole();
                        }
                      }}
                      placeholder="Descripción breve de tareas (opcional)"
                      className="sm:col-span-6 px-3 py-2 text-xs border border-slate-200 rounded-md"
                    />
                    <button
                      type="button"
                      onClick={handleAddWorkerRole}
                      className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Añadir Rol</span>
                    </button>
                  </div>
                </div>

              </CollapsibleSection>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {savingSettings ? 'Guardando...' : 'Guardar Configuración de Empresa'}
                  </span>
                </button>
              </div>
            </form>
          )}
          {effectiveSection === 'empresa' && (
            <WorkCenterMapBoard data={data} onRefresh={onRefresh} canEditZones={true} />
          )}

          {/* =============================================================== */}
          {/* 1B. CONFIGURACIÓN DE LA APLICACIÓN (SQL MARIADB Y SMTP)         */}
          {/* =============================================================== */}
          {effectiveSection === 'aplicacion' && (
            <form onSubmit={handleSaveSettings} className="space-y-5">
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  El nombre de la empresa, logotipo, turnos predefinidos y roles de trabajadores se gestionan en{' '}
                  <strong className="text-slate-900">Configuración de Empresa</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveSection('empresa')}
                  className="text-xs font-semibold text-amber-700 hover:text-amber-800 whitespace-nowrap shrink-0 text-left sm:text-right"
                >
                  Ir a Configuración de Empresa →
                </button>
              </div>

              {/* SQL MariaDB Connection Config */}
              <CollapsibleSection
                title="Conexión Base de Datos SQL (MariaDB)"
                subtitle="Parámetros de conexión del servidor MariaDB alojado. La contraseña se mantiene únicamente en las variables de entorno del servidor (MARIADB_PASSWORD)."
                icon={<Database className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-4"
                headerActions={
                  <button
                    type="button"
                    onClick={handleTestSqlConnection}
                    disabled={testingSql}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-amber-400 text-slate-950 hover:bg-amber-300 rounded-md whitespace-nowrap shrink-0 disabled:opacity-60 shadow-xs"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${testingSql ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{testingSql ? 'Verificando...' : 'Probar Conexión SQL'}</span>
                  </button>
                }
              >

                {connStatus && (
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900">Motor activo:</span>{' '}
                      <span className="font-mono">
                        {connStatus.storageEngine === 'mariadb'
                          ? 'MariaDB (Servidor Host)'
                          : 'Vista previa local (sin MARIADB_HOST activo)'}
                      </span>
                    </div>
                    <div className="text-slate-600">
                      Secreto <code className="font-mono">MARIADB_PASSWORD</code>:{' '}
                      <span
                        className={
                          connStatus.sqlPasswordSet
                            ? 'font-semibold text-emerald-700'
                            : 'font-semibold text-amber-700'
                        }
                      >
                        {connStatus.sqlPasswordSet
                          ? 'Configurado en servidor'
                          : 'Pendiente en variables del host'}
                      </span>
                    </div>
                  </div>
                )}

                {sqlTestResult && (
                  <div
                    className={`p-3 rounded-md border text-xs font-medium ${
                      sqlTestResult.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    {sqlTestResult.message}
                    {sqlTestResult.ok && (
                      <span className="font-mono ml-2">({sqlTestResult.latencyMs} ms)</span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Servidor / Host MariaDB
                    </label>
                    <input
                      value={settings.app_config.sql.host}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            sql: { ...settings.app_config.sql, host: e.target.value },
                          },
                        })
                      }
                      placeholder="db.tuhost.es"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Puerto SQL
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="65535"
                      value={settings.app_config.sql.port}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            sql: { ...settings.app_config.sql, port: Number(e.target.value) },
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Base de Datos
                    </label>
                    <input
                      value={settings.app_config.sql.database}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            sql: { ...settings.app_config.sql, database: e.target.value },
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Usuario SQL
                    </label>
                    <input
                      value={settings.app_config.sql.user}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            sql: { ...settings.app_config.sql, user: e.target.value },
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-end">
                    <label className="w-full flex items-center gap-2.5 px-3 py-2 border border-slate-200 rounded-md cursor-pointer bg-slate-50">
                      <input
                        type="checkbox"
                        checked={settings.app_config.sql.use_ssl}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            app_config: {
                              ...settings.app_config,
                              sql: { ...settings.app_config.sql, use_ssl: e.target.checked },
                            },
                          })
                        }
                        className="accent-amber-600"
                      />
                      <span className="text-xs font-medium text-slate-800">
                        Usar conexión cifrada SSL/TLS hacia MariaDB
                      </span>
                    </label>
                  </div>
                  <div className="sm:col-span-2 flex items-end">
                    <label className="w-full flex items-center gap-2.5 px-3 py-2 border border-slate-200 rounded-md cursor-pointer bg-slate-50">
                      <input
                        type="checkbox"
                        checked={settings.app_config.sql.auto_sync !== false}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            app_config: {
                              ...settings.app_config,
                              sql: { ...settings.app_config.sql, auto_sync: e.target.checked },
                            },
                          })
                        }
                        className="accent-amber-600"
                      />
                      <span className="text-xs font-medium text-slate-800">
                        Sincronización automática en tiempo real al añadir, editar o borrar datos
                      </span>
                    </label>
                  </div>
                </div>

                {/* Tablas de Base de Datos SQL: Inspección, Creación y Sincronización */}
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <Database className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                          <span>Tablas de Base de Datos SQL (11 tablas InnoDB)</span>
                        </h4>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Cree automáticamente las tablas requeridas en su conexión MariaDB y verifique los registros sincronizados. Cada alta, modificación o eliminación en la aplicación se guarda y sincroniza directamente con SQL.
                        </p>
                        {sqlSchemaStatus && (
                          <p className="text-[11px] text-slate-500 font-mono">
                            {sqlSchemaStatus.sqlEnvConfigured
                              ? `Destino activo: ${sqlSchemaStatus.target.user}@${sqlSchemaStatus.target.host}:${sqlSchemaStatus.target.port}/${sqlSchemaStatus.target.database}`
                              : 'Destino SQL pendiente de configurar en variables de entorno del servidor (.env / Docker)'}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleRefreshSqlTables}
                          disabled={loadingSqlTables || creatingSqlTables || syncingSqlNow}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 rounded-md whitespace-nowrap disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${loadingSqlTables ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{loadingSqlTables ? 'Comprobando...' : 'Verificar Tablas'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCreateSqlTables}
                          disabled={creatingSqlTables || loadingSqlTables || syncingSqlNow}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-md whitespace-nowrap disabled:opacity-60"
                        >
                          <Database className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                          <span>
                            {creatingSqlTables
                              ? 'Creando Tablas...'
                              : 'Crear Tablas en Base de Datos'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSyncSqlNow}
                          disabled={syncingSqlNow || creatingSqlTables || loadingSqlTables}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 rounded-md whitespace-nowrap disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${syncingSqlNow ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{syncingSqlNow ? 'Sincronizando...' : 'Sincronizar Ahora'}</span>
                        </button>
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={seedIfEmptyOnCreate}
                        onChange={(e) => setSeedIfEmptyOnCreate(e.target.checked)}
                        className="accent-amber-600"
                      />
                      <span>
                        Cargar datos iniciales de demostración si la base está vacía al crear las tablas
                      </span>
                    </label>

                    {sqlSchemaFeedback && (
                      <div
                        className={`p-3 rounded-md border text-xs font-medium ${
                          sqlSchemaFeedback.ok
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        {sqlSchemaFeedback.message}
                      </div>
                    )}

                    {sqlSchemaStatus && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {sqlSchemaStatus.tables.map((tbl) => (
                          <div
                            key={tbl.name}
                            className="p-2.5 rounded-md bg-white border border-slate-200 flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {tbl.label}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 truncate">
                                {tbl.name}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                {tbl.description}
                              </div>
                            </div>
                            <div className="text-right shrink-0 space-y-1">
                              <span
                                className={`inline-block px-2 py-0.5 text-[10px] font-semibold rounded border ${
                                  tbl.exists
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                }`}
                              >
                                {tbl.exists ? 'Creada' : 'Pendiente'}
                              </span>
                              <div className="text-[11px] font-mono text-slate-600 tabular-nums">
                                {tbl.exists ? `${tbl.rows} reg.` : '—'}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Despliegue en Servidor MariaDB (migrado desde Resumen Operativo) */}
                <div className="pt-2">
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Database className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                        <span>Despliegue en Servidor MariaDB</span>
                      </h4>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {data.storageEngine === 'mariadb'
                          ? 'Conectado a su instancia MariaDB mediante variables de entorno del servidor.'
                          : 'Modo vista previa activo. Para conectar a su servidor MariaDB alojado, importe el esquema SQL o use el botón "Crear Tablas en Base de Datos" una vez definidas las variables MARIADB_* en su host.'}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        Repositorio: https://github.com/vpolooro/Minetrace_demo.git · Docker: /DATA/AppData/tracemine (puerto 4000)
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <a
                        href="/api/erp/schema"
                        download="schema_mariadb.sql"
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 shadow-xs transition-colors whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Descargar schema_mariadb.sql</span>
                      </a>
                      <span className="text-xs text-slate-500 font-mono whitespace-nowrap">
                        11 tablas InnoDB · utf8mb4
                      </span>
                    </div>
                  </div>
                </div>
              </CollapsibleSection>

              {/* SMTP Email Server Config */}
              <CollapsibleSection
                title="Servidor SMTP (Correo de la Aplicación y Alertas)"
                subtitle="Configuración del correo saliente para avisos de ITV, seguros, stock mínimo y notificaciones. La clave SMTP se lee de SMTP_PASSWORD en el servidor."
                icon={<Mail className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-4"
                headerActions={
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={settings.app_config.smtp.enabled}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            smtp: { ...settings.app_config.smtp, enabled: e.target.checked },
                          },
                        })
                      }
                      className="accent-amber-500"
                    />
                    <span>Habilitar correo SMTP</span>
                  </label>
                }
              >

                {connStatus && (
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      Secreto <code className="font-mono">SMTP_PASSWORD</code>:{' '}
                      <span
                        className={
                          connStatus.smtpPasswordSet
                            ? 'font-semibold text-emerald-700'
                            : 'font-semibold text-amber-700'
                        }
                      >
                        {connStatus.smtpPasswordSet
                          ? 'Configurado en servidor'
                          : 'Pendiente en variables del host'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyEnvSnippet}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 rounded"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>{copiedEnv ? 'Variables .env copiadas' : 'Copiar bloque .env'}</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Servidor SMTP (Host)
                    </label>
                    <input
                      value={settings.app_config.smtp.host}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            smtp: { ...settings.app_config.smtp, host: e.target.value },
                          },
                        })
                      }
                      placeholder="smtp.tudominio.es"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Puerto SMTP
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="65535"
                      value={settings.app_config.smtp.port}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            smtp: { ...settings.app_config.smtp, port: Number(e.target.value) },
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Seguridad / Cifrado
                    </label>
                    <select
                      value={settings.app_config.smtp.encryption}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            smtp: {
                              ...settings.app_config.smtp,
                              encryption: e.target.value as SmtpEncryption,
                            },
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                    >
                      <option value="tls">STARTTLS (Puerto 587)</option>
                      <option value="ssl">SSL / TLS (Puerto 465)</option>
                      <option value="none">Sin cifrado (Puerto 25)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Usuario SMTP
                    </label>
                    <input
                      value={settings.app_config.smtp.user}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            smtp: { ...settings.app_config.smtp, user: e.target.value },
                          },
                        })
                      }
                      placeholder="alertas@tudominio.es"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nombre Remitente
                    </label>
                    <input
                      value={settings.app_config.smtp.from_name}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            smtp: { ...settings.app_config.smtp, from_name: e.target.value },
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Email Remitente
                    </label>
                    <input
                      type="email"
                      value={settings.app_config.smtp.from_email}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            smtp: { ...settings.app_config.smtp, from_email: e.target.value },
                          },
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Correo Destinatario de Alertas (ITV, Seguros y Stock Mínimo)
                    </label>
                    <input
                      type="email"
                      value={settings.app_config.smtp.alerts_recipient_email}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          app_config: {
                            ...settings.app_config,
                            smtp: {
                              ...settings.app_config.smtp,
                              alerts_recipient_email: e.target.value,
                            },
                          },
                        })
                      }
                      placeholder="responsable@cantera.es"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                    />
                  </div>
                </div>

              </CollapsibleSection>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {savingSettings ? 'Guardando...' : 'Guardar Configuración de Aplicación'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* =============================================================== */}
          {/* 2. SECCIÓN MAQUINARIA                                           */}
          {/* =============================================================== */}
          {effectiveSection === 'maquinaria' && (
            <form onSubmit={handleSaveSettings}>
              <CollapsibleSection
                title="Parámetros de Maquinaria y Costes de Producción"
                subtitle="Referencia de coste por tonelada triturada, equipos fijos de planta y turnos productivos"
                icon={<Factory className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-5"
              >

              <div className="max-w-sm">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Coste Objetivo de Producción (€ / tonelada)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={settings.machinery.target_cost_per_ton_eur}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      machinery: {
                        ...settings.machinery,
                        target_cost_per_ton_eur: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 items-start">
                <StringListEditor
                  label="Equipos Fijos de Planta Predefinidos"
                  items={settings.machinery.plant_equipment_presets}
                  placeholder="Ej: Criba Primaria Powerscreen"
                  onChange={(plant_equipment_presets) =>
                    setSettings({
                      ...settings,
                      machinery: { ...settings.machinery, plant_equipment_presets },
                    })
                  }
                />
                <div className="p-4 rounded-md border border-slate-200 bg-slate-50 space-y-2">
                  <div className="text-xs font-semibold text-slate-900">
                    Turnos de Trabajo Predefinidos ({settings.machinery.default_shifts.length})
                  </div>
                  <p className="text-xs text-slate-500">
                    Los turnos de trabajo se administran de forma centralizada en la sección{' '}
                    <strong className="text-slate-700">Configuración de Empresa</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('empresa')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:text-amber-800"
                  >
                    <span>Gestionar turnos en Configuración de Empresa →</span>
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>{savingSettings ? 'Guardando...' : 'Guardar Parámetros Maquinaria'}</span>
                </button>
              </div>
              </CollapsibleSection>
            </form>
          )}
          {effectiveSection === 'maquinaria' && (
            <AdminMachineryRecordsPanel
              data={data}
              onRefresh={onRefresh}
              onStatus={setStatusMsg}
              onError={setErrorMsg}
            />
          )}

          {/* =============================================================== */}
          {/* 3. SECCIÓN ACOPIOS E INVENTARIO                                 */}
          {/* =============================================================== */}
          {effectiveSection === 'inventario' && (
            <form onSubmit={handleSaveSettings}>
              <CollapsibleSection
                title="Parámetros de Acopios e Inventario"
                subtitle="Reglas de alerta de stock mínimo, capacidad estándar por acopio y familias de áridos"
                icon={<Layers className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-5"
              >

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Alerta Stock Mínimo (% capacidad)
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="90"
                    value={settings.inventory.default_min_alert_pct}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setSettings({
                        ...settings,
                        inventory: { ...settings.inventory, default_min_alert_pct: val },
                        machinery: { ...settings.machinery, default_min_alert_pct: val },
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Capacidad Estándar Acopio (t)
                  </label>
                  <input
                    type="number"
                    min="100"
                    step="500"
                    value={settings.inventory.default_capacity_tons}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        inventory: {
                          ...settings.inventory,
                          default_capacity_tons: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <label className="flex items-center gap-2.5 p-2.5 border border-slate-200 rounded-md cursor-pointer bg-slate-50">
                  <input
                    type="checkbox"
                    checked={settings.inventory.require_reference_doc}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        inventory: {
                          ...settings.inventory,
                          require_reference_doc: e.target.checked,
                        },
                      })
                    }
                    className="accent-amber-600"
                  />
                  <span className="text-xs font-medium text-slate-800">
                    Exigir albarán / ref. en salidas
                  </span>
                </label>
              </div>

              <StringListEditor
                label="Familias y Categorías de Áridos"
                items={settings.inventory.material_categories}
                placeholder="Ej: Todo-uno Calizo 0/32"
                onChange={(material_categories) =>
                  setSettings({
                    ...settings,
                    inventory: { ...settings.inventory, material_categories },
                  })
                }
              />

              <StringListEditor
                label="Zonas de Acopio (independientes de las Zonas de Trabajo)"
                items={settings.inventory.stockpile_zones ?? []}
                placeholder="Ej: Explanada Este · Áridos Finos"
                onChange={(stockpile_zones) =>
                  setSettings({
                    ...settings,
                    inventory: { ...settings.inventory, stockpile_zones },
                  })
                }
              />

              <div className="pt-3 border-t border-slate-100 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>{savingSettings ? 'Guardando...' : 'Guardar Parámetros Acopios'}</span>
                </button>
              </div>
              </CollapsibleSection>
            </form>
          )}
          {effectiveSection === 'inventario' && (
            <AdminInventoryRecordsPanel
              data={data}
              onRefresh={onRefresh}
              onStatus={setStatusMsg}
              onError={setErrorMsg}
            />
          )}
          {effectiveSection === 'inventario' && (
            <StockpileZoneMapBoard
              data={data}
              onRefresh={onRefresh}
              canEditZones={true}
            />
          )}

          {/* =============================================================== */}
          {/* 4. SECCIÓN FLOTAS DE VEHÍCULOS                                  */}
          {/* =============================================================== */}
          {effectiveSection === 'flota' && (
            <form onSubmit={handleSaveSettings}>
              <CollapsibleSection
                title="Parámetros de Flotas de Vehículos, Taller y Plazos"
                subtitle="Preavisos de ITV y seguros, frecuencias de mantenimiento preventivo y precios guía de combustible"
                icon={<Truck className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-5"
              >

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Días preaviso ITV / Seguros
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="180"
                    value={settings.fleet.default_alert_days_before}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        fleet: {
                          ...settings.fleet,
                          default_alert_days_before: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Intervalo Revisión (Horas)
                  </label>
                  <input
                    type="number"
                    min="50"
                    step="50"
                    value={settings.fleet.preventive_interval_hours}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        fleet: {
                          ...settings.fleet,
                          preventive_interval_hours: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Intervalo Revisión (Km)
                  </label>
                  <input
                    type="number"
                    min="1000"
                    step="1000"
                    value={settings.fleet.preventive_interval_km}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        fleet: {
                          ...settings.fleet,
                          preventive_interval_km: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Precio Ref. Gasóleo B (€/L)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={settings.fleet.default_fuel_price_b}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        fleet: {
                          ...settings.fleet,
                          default_fuel_price_b: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Precio Ref. Gasóleo A (€/L)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={settings.fleet.default_fuel_price_a}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        fleet: {
                          ...settings.fleet,
                          default_fuel_price_a: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>{savingSettings ? 'Guardando...' : 'Guardar Parámetros Flota'}</span>
                </button>
              </div>
              </CollapsibleSection>
            </form>
          )}
          {effectiveSection === 'flota' && (
            <AdminFleetRecordsPanel
              data={data}
              onRefresh={onRefresh}
              onStatus={setStatusMsg}
              onError={setErrorMsg}
            />
          )}

          {/* =============================================================== */}
          {/* 5. SECCIÓN CONTROL DE PRESENCIA                                 */}
          {/* =============================================================== */}
          {effectiveSection === 'presencia' && (
            <form onSubmit={handleSaveSettings}>
              <CollapsibleSection
                title="Parámetros de Control de Presencia y Portal Móvil"
                subtitle="Reglas de cómputo de jornadas, pausas por defecto y opciones del fichaje desde móvil (/fichaje)"
                icon={<ClipboardClock className="h-4 w-4 text-amber-400" aria-hidden="true" />}
                defaultOpen={false}
                contentClassName="p-5 space-y-5"
              >

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Jornada Diaria Estándar (horas)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="16"
                    value={settings.presence.default_daily_hours}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        presence: {
                          ...settings.presence,
                          default_daily_hours: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Pausa Descanso por Defecto (min)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="240"
                    value={settings.presence.default_break_minutes}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        presence: {
                          ...settings.presence,
                          default_break_minutes: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>

                <label className="flex items-center gap-2.5 p-3 border border-slate-200 rounded-md cursor-pointer bg-slate-50">
                  <input
                    type="checkbox"
                    checked={settings.presence.allow_worker_manual_hours}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        presence: {
                          ...settings.presence,
                          allow_worker_manual_hours: e.target.checked,
                        },
                      })
                    }
                    className="accent-amber-600"
                  />
                  <span className="text-xs font-medium text-slate-800">
                    Permitir horas manuales al trabajador
                  </span>
                </label>

                <label className="flex items-center gap-2.5 p-3 border border-slate-200 rounded-md cursor-pointer bg-slate-50">
                  <input
                    type="checkbox"
                    checked={settings.presence.require_zone_and_equipment}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        presence: {
                          ...settings.presence,
                          require_zone_and_equipment: e.target.checked,
                        },
                      })
                    }
                    className="accent-amber-600"
                  />
                  <span className="text-xs font-medium text-slate-800">
                    Exigir zona y equipo obligatorio al fichar
                  </span>
                </label>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>{savingSettings ? 'Guardando...' : 'Guardar Parámetros Presencia'}</span>
                </button>
              </div>
              </CollapsibleSection>
            </form>
          )}
          {effectiveSection === 'presencia' && (
            <AdminPresenceRecordsPanel
              data={data}
              onRefresh={onRefresh}
              onStatus={setStatusMsg}
              onError={setErrorMsg}
            />
          )}

          {/* =============================================================== */}
          {/* 6. USUARIOS DE APLICACIÓN (SEPARADO DE TRABAJADORES)            */}
          {/* =============================================================== */}
          {effectiveSection === 'usuarios' && (
            <CollapsibleSection
              title="Usuarios de Acceso al ERP (Control de Aplicación)"
              subtitle="Altas, bajas y asignación de roles para dirección, encargados y perfiles de consulta"
              icon={<Shield className="h-5 w-5 text-amber-400" aria-hidden="true" />}
              badge={`${data.appUsers.length} usuarios`}
              defaultOpen={false}
              headerActions={
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowNewUserModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 shadow-xs"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Alta Usuario ERP</span>
                </button>
              }
            >

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4">Usuario</th>
                      <th className="py-2.5 px-4">Nombre Completo</th>
                      <th className="py-2.5 px-4">Email</th>
                      <th className="py-2.5 px-4">Rol de Aplicación</th>
                      <th className="py-2.5 px-4">Estado</th>
                      <th className="py-2.5 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {data.appUsers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                          No hay cuentas de usuario registradas en base de datos. Cree usuarios para encargados o perfiles de consulta.
                        </td>
                      </tr>
                    ) : (
                      data.appUsers.map((u) => (
                        <tr key={u.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
                          <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-800">
                            {u.username}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-slate-900">
                            {u.full_name}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            {u.email || '—'}
                          </td>
                          <td className="py-2.5 px-4">
                            <select
                              value={u.role}
                              disabled={submitting}
                              onChange={(e) =>
                                handleUpdateAppUser(u, { role: e.target.value as AppUserRole })
                              }
                              className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
                              aria-label={`Rol de ${u.username}`}
                            >
                              {APP_USER_ROLES.map((r) => (
                                <option key={r.code} value={r.code}>
                                  {r.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-4">
                            <span
                              className={`text-xs font-medium ${
                                u.active ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {u.active ? 'Activo (Alta)' : 'Inactivo (Baja)'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setFocusPermUserId(u.id);
                                const el = document.getElementById('admin-access-control-editor');
                                el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }}
                              title="Controlar qué apartados y secciones puede ver este usuario"
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border rounded transition-colors ${
                                settings.user_permissions?.[String(u.id)]
                                  ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <Sliders className="h-3 w-3" aria-hidden="true" />
                              <span>
                                {settings.user_permissions?.[String(u.id)]
                                  ? 'Secciones (Pers.)'
                                  : 'Secciones'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditUserTarget(u);
                                setEditUserForm({
                                  username: u.username,
                                  full_name: u.full_name,
                                  email: u.email,
                                  role: u.role,
                                  active: u.active,
                                  new_password: '',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetUserTarget(u);
                                setResetUserPass('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                            >
                              <KeyRound className="h-3 w-3" aria-hidden="true" />
                              <span>Clave</span>
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleUpdateAppUser(u, { active: !u.active })}
                              className={`px-2.5 py-1 text-xs font-medium border rounded ${
                                u.active
                                  ? 'border-red-200 text-red-700 hover:bg-red-50'
                                  : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              {u.active ? 'Dar de Baja' : 'Reactivar Alta'}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>
          )}

          {effectiveSection === 'usuarios' && (
            <AccessControlEditor
              appUsers={data.appUsers}
              rolePermissions={settings.role_permissions}
              userPermissions={settings.user_permissions}
              focusUserId={focusPermUserId}
              onClearFocusUser={() => setFocusPermUserId(null)}
              onChange={(nextRolePerms, nextUserPerms) =>
                setSettings((prev) => ({
                  ...prev,
                  role_permissions: nextRolePerms,
                  user_permissions: nextUserPerms,
                }))
              }
              onSave={handleSaveSettings}
              saving={savingSettings}
            />
          )}

          {/* =============================================================== */}
          {/* 7. TRABAJADORES (ALTAS/BAJAS, FOTO CARNET 3:4 Y PIN)            */}
          {/* =============================================================== */}
          {effectiveSection === 'trabajadores' && (
            <CollapsibleSection
              title="Trabajadores: Altas, Bajas, Foto Carnet y Acceso Móvil"
              subtitle="Gestione altas/bajas, suba la foto tipo carnet (3:4) visible en el portal del trabajador y asigne su PIN personal"
              icon={<UserCheck className="h-5 w-5 text-amber-400" aria-hidden="true" />}
              badge={`${data.workers.length} trabajadores`}
              defaultOpen={false}
              headerActions={
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setShowNewWorkerModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 shadow-xs"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Alta Trabajador</span>
                </button>
              }
            >

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4">Carnet</th>
                      <th className="py-2.5 px-4">Trabajador</th>
                      <th className="py-2.5 px-4">Puesto / Rol</th>
                      <th className="py-2.5 px-4">Centro · Turno</th>
                      <th className="py-2.5 px-4">Portal (/fichaje)</th>
                      <th className="py-2.5 px-4">Estado</th>
                      <th className="py-2.5 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {data.workers.map((w) => (
                      <tr key={w.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-amber-50/40 transition-colors">
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoWorkerTarget(w);
                              setPhotoDraftUrl(w.photo_url || '');
                            }}
                            title="Gestionar foto tipo carnet"
                            className="group relative h-12 w-9 rounded border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center shrink-0"
                          >
                            {w.photo_url ? (
                              <img
                                src={w.photo_url}
                                alt={`Foto carnet de ${w.full_name}`}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <span className="text-[11px] font-bold text-slate-500">
                                {getInitials(w.full_name)}
                              </span>
                            )}
                            <span className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <Camera className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                            </span>
                          </button>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{w.full_name}</div>
                          <div className="font-mono text-xs text-slate-500">
                            {w.employee_code}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <select
                            value={w.role_type}
                            disabled={submitting}
                            onChange={(e) =>
                              handleUpdateWorker(w, {
                                role_type: e.target.value as WorkerRole,
                              })
                            }
                            className="px-2.5 py-1 text-xs border border-slate-200 rounded bg-white"
                            aria-label={`Puesto de ${w.full_name}`}
                          >
                            {!configuredRoles.some((r) => r.code === w.role_type) && (
                              <option value={w.role_type}>
                                {getWorkerRoleLabel(w.role_type, settings.general.worker_roles)}
                              </option>
                            )}
                            {configuredRoles.map((r) => (
                              <option key={r.code} value={r.code}>
                                {r.label}
                                {!r.active ? ' (inactivo)' : ''}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">
                          <div>{w.work_center}</div>
                          <div className="font-mono text-slate-400">
                            {w.scheduled_shift} · {w.daily_contract_hours} h/día
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-xs">
                          {w.has_pin ? (
                            <span className="text-emerald-700 font-medium">PIN activo</span>
                          ) : (
                            <span className="text-amber-700 font-medium">Pendiente activar</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <select
                            value={w.status || (w.active ? 'activo' : 'baja')}
                            disabled={submitting}
                            onChange={(e) =>
                              handleUpdateWorker(w, {
                                status: e.target.value as any,
                                active: e.target.value === 'activo',
                              })
                            }
                            className="px-2 py-1 text-xs border border-slate-200 rounded bg-white font-medium"
                            aria-label={`Estado de ${w.full_name}`}
                          >
                            <option value="activo">Activo</option>
                            <option value="baja">Baja</option>
                            <option value="baja_enfermedad">Baja por Enfermedad</option>
                            <option value="vacaciones">Vacaciones</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setEditWorkerTarget(w);
                              setEditWorkerForm({
                                employee_code: w.employee_code,
                                full_name: w.full_name,
                                role_type: w.role_type,
                                work_center: w.work_center,
                                scheduled_shift: w.scheduled_shift,
                                daily_contract_hours: String(w.daily_contract_hours),
                                photo_url: w.photo_url || '',
                                active: w.active,
                                status: w.status || (w.active ? 'activo' : 'baja'),
                                new_pin: '',
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPhotoWorkerTarget(w);
                              setPhotoDraftUrl(w.photo_url || '');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                          >
                            <Camera className="h-3 w-3" aria-hidden="true" />
                            <span>Foto</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPinWorkerTarget(w);
                              setWorkerNewPin('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                          >
                            <KeyRound className="h-3 w-3" aria-hidden="true" />
                            <span>PIN</span>
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleDeleteWorker(w)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-red-200 text-red-700 rounded hover:bg-red-50"
                            title="Eliminar trabajador permanentemente"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>Eliminar</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapsibleSection>
          )}
        </div>
      </div>

      {/* MODAL: NEW APP USER */}
      {showNewUserModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Alta de Usuario de Aplicación
              </h3>
              <button
                type="button"
                onClick={() => setShowNewUserModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateAppUser} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Identificador de Usuario
                </label>
                <input
                  required
                  value={newUserForm.username}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, username: e.target.value })
                  }
                  placeholder="ej: encargado_norte"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre Completo
                </label>
                <input
                  required
                  value={newUserForm.full_name}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, full_name: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Correo Electrónico
                </label>
                <input
                  type="email"
                  value={newUserForm.email}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, email: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Rol de Acceso
                </label>
                <select
                  value={newUserForm.role}
                  onChange={(e) =>
                    setNewUserForm({
                      ...newUserForm,
                      role: e.target.value as AppUserRole,
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  {Object.entries(APP_ROLE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Contraseña Inicial (mín. 4 caracteres)
                </label>
                <input
                  required
                  type="password"
                  minLength={4}
                  value={newUserForm.password}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, password: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewUserModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Creando...' : 'Crear Usuario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RESET APP USER PASSWORD */}
      {resetUserTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Cambiar Clave — {resetUserTarget.username}
              </h3>
              <button
                type="button"
                onClick={() => setResetUserTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await handleUpdateAppUser(resetUserTarget, {
                  new_password: resetUserPass,
                });
                setResetUserTarget(null);
              }}
              className="mt-4 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nueva Contraseña (mín. 4 caracteres)
                </label>
                <input
                  required
                  type="password"
                  minLength={4}
                  value={resetUserPass}
                  onChange={(e) => setResetUserPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setResetUserTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                >
                  Actualizar Clave
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NEW WORKER (WITH PASSPORT CARNET PHOTO UPLOAD) */}
      {showNewWorkerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Alta de Nuevo Trabajador
              </h3>
              <button
                type="button"
                onClick={() => setShowNewWorkerModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateWorker} className="mt-4 space-y-4">
              {/* Foto Carnet 3:4 Uploader */}
              <div className="flex items-center gap-4 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="h-24 w-[72px] rounded-md border border-slate-300 bg-white overflow-hidden flex items-center justify-center shrink-0">
                  {newWorkerForm.photo_url ? (
                    <img
                      src={newWorkerForm.photo_url}
                      alt="Vista previa foto carnet"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Camera className="h-5 w-5 text-slate-400" aria-hidden="true" />
                  )}
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    Foto Tipo Carnet (Formato 3:4)
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Se recorta automáticamente en proporción carnet y se muestra en el portal móvil del trabajador.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer">
                      <Upload className="h-3 w-3" aria-hidden="true" />
                      <span>Subir Foto</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleNewWorkerPhotoChange}
                        className="hidden"
                      />
                    </label>
                    {newWorkerForm.photo_url && (
                      <button
                        type="button"
                        onClick={() => setNewWorkerForm({ ...newWorkerForm, photo_url: '' })}
                        className="px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded hover:bg-red-50"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código Empleado
                  </label>
                  <input
                    required
                    value={newWorkerForm.employee_code}
                    onChange={(e) =>
                      setNewWorkerForm({ ...newWorkerForm, employee_code: e.target.value })
                    }
                    placeholder="EMP-009"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Puesto / Rol
                  </label>
                  <select
                    value={newWorkerForm.role_type}
                    onChange={(e) =>
                      setNewWorkerForm({
                        ...newWorkerForm,
                        role_type: e.target.value as WorkerRole,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {activeWorkerRoles.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre Completo
                </label>
                <input
                  required
                  value={newWorkerForm.full_name}
                  onChange={(e) =>
                    setNewWorkerForm({ ...newWorkerForm, full_name: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Centro de Trabajo
                </label>
                <select
                  value={newWorkerForm.work_center}
                  onChange={(e) =>
                    setNewWorkerForm({ ...newWorkerForm, work_center: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  {settings.general.work_centers.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Turno Habitual
                  </label>
                  <input
                    required
                    value={newWorkerForm.scheduled_shift}
                    onChange={(e) =>
                      setNewWorkerForm({
                        ...newWorkerForm,
                        scheduled_shift: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Contrato/Día
                  </label>
                  <input
                    required
                    type="number"
                    step="0.5"
                    min="1"
                    max="16"
                    value={newWorkerForm.daily_contract_hours}
                    onChange={(e) =>
                      setNewWorkerForm({
                        ...newWorkerForm,
                        daily_contract_hours: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  PIN Personal Inicial (opcional; si queda vacío el trabajador lo elige en su primer acceso)
                </label>
                <input
                  type="password"
                  minLength={4}
                  maxLength={16}
                  value={newWorkerForm.pin}
                  onChange={(e) =>
                    setNewWorkerForm({ ...newWorkerForm, pin: e.target.value })
                  }
                  placeholder="Ej: 4821"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewWorkerModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Dar de Alta Trabajador'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: WORKER CARNET PHOTO UPLOAD / EDIT */}
      {photoWorkerTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Foto Tipo Carnet — {photoWorkerTarget.full_name}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {photoWorkerTarget.employee_code} ·{' '}
                  {getWorkerRoleLabel(photoWorkerTarget.role_type, settings.general.worker_roles)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoWorkerTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Live Carnet Card Preview */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center gap-4">
              <div className="h-32 w-24 rounded-lg border-2 border-white shadow-sm bg-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                {photoDraftUrl ? (
                  <img
                    src={photoDraftUrl}
                    alt={`Foto carnet ${photoWorkerTarget.full_name}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="font-display text-lg font-bold text-slate-500">
                    {getInitials(photoWorkerTarget.full_name)}
                  </span>
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-700">
                  Carnet Operario
                </div>
                <div className="text-sm font-bold text-slate-900 truncate">
                  {photoWorkerTarget.full_name}
                </div>
                <div className="text-xs font-mono text-slate-600">
                  {photoWorkerTarget.employee_code}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {photoWorkerTarget.work_center}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Seleccionar Foto (JPG/PNG)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleEditWorkerPhotoChange}
                  className="hidden"
                />
              </label>
              {photoDraftUrl && (
                <button
                  type="button"
                  onClick={() => setPhotoDraftUrl('')}
                  className="px-3 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50"
                >
                  Eliminar Foto
                </button>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPhotoWorkerTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  await handleUpdateWorker(photoWorkerTarget, {
                    photo_url: photoDraftUrl,
                  });
                  setPhotoWorkerTarget(null);
                }}
                className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
              >
                {submitting ? 'Guardando...' : 'Guardar Foto Carnet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT APP USER (ALL FIELDS) */}
      {editUserTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Usuario ERP — {editUserTarget.username}
              </h3>
              <button
                type="button"
                onClick={() => setEditUserTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await handleUpdateAppUser(editUserTarget, {
                  username: editUserForm.username,
                  full_name: editUserForm.full_name,
                  email: editUserForm.email,
                  role: editUserForm.role,
                  active: editUserForm.active,
                  new_password:
                    editUserForm.new_password.trim().length >= 4
                      ? editUserForm.new_password.trim()
                      : undefined,
                });
                setEditUserTarget(null);
              }}
              className="mt-4 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Identificador de Usuario
                </label>
                <input
                  required
                  value={editUserForm.username}
                  onChange={(e) =>
                    setEditUserForm({ ...editUserForm, username: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre Completo
                </label>
                <input
                  required
                  value={editUserForm.full_name}
                  onChange={(e) =>
                    setEditUserForm({ ...editUserForm, full_name: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Correo Electrónico
                </label>
                <input
                  type="email"
                  value={editUserForm.email}
                  onChange={(e) => setEditUserForm({ ...editUserForm, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Rol de Acceso
                  </label>
                  <select
                    value={editUserForm.role}
                    onChange={(e) =>
                      setEditUserForm({
                        ...editUserForm,
                        role: e.target.value as AppUserRole,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {Object.entries(APP_ROLE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="w-full flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-md cursor-pointer bg-slate-50">
                    <input
                      type="checkbox"
                      checked={editUserForm.active}
                      onChange={(e) =>
                        setEditUserForm({ ...editUserForm, active: e.target.checked })
                      }
                      className="accent-amber-600"
                    />
                    <span className="text-xs font-medium text-slate-800">Usuario Activo</span>
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nueva Contraseña (opcional; dejar vacío para mantener)
                </label>
                <input
                  type="password"
                  minLength={4}
                  value={editUserForm.new_password}
                  onChange={(e) =>
                    setEditUserForm({ ...editUserForm, new_password: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditUserTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Guardar Usuario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT WORKER (ALL FIELDS + PHOTO + PIN) */}
      {editWorkerTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                Editar Trabajador — {editWorkerTarget.full_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditWorkerTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await handleUpdateWorker(editWorkerTarget, {
                  employee_code: editWorkerForm.employee_code,
                  full_name: editWorkerForm.full_name,
                  role_type: editWorkerForm.role_type,
                  work_center: editWorkerForm.work_center,
                  scheduled_shift: editWorkerForm.scheduled_shift,
                  daily_contract_hours: Number(editWorkerForm.daily_contract_hours),
                  photo_url: editWorkerForm.photo_url,
                  status: editWorkerForm.status,
                  active: editWorkerForm.status === 'activo',
                  new_pin:
                    editWorkerForm.new_pin.trim().length >= 4
                      ? editWorkerForm.new_pin.trim()
                      : undefined,
                });
                setEditWorkerTarget(null);
              }}
              className="mt-4 space-y-4"
            >
              <div className="flex items-center gap-4 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="h-20 w-[60px] rounded border border-slate-300 bg-white overflow-hidden flex items-center justify-center shrink-0">
                  {editWorkerForm.photo_url ? (
                    <img
                      src={editWorkerForm.photo_url}
                      alt={`Foto carnet de ${editWorkerForm.full_name}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-xs font-bold text-slate-400">
                      {getInitials(editWorkerForm.full_name)}
                    </span>
                  )}
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="text-xs font-semibold text-slate-900">Foto Tipo Carnet (3:4)</div>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer">
                      <Upload className="h-3 w-3" aria-hidden="true" />
                      <span>Cambiar Foto</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const dataUrl = await processWorkerCarnetPhoto(file);
                            setEditWorkerForm((prev) => ({ ...prev, photo_url: dataUrl }));
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error ? err.message : 'Error al procesar foto.',
                            );
                          } finally {
                            e.target.value = '';
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                    {editWorkerForm.photo_url && (
                      <button
                        type="button"
                        onClick={() => setEditWorkerForm({ ...editWorkerForm, photo_url: '' })}
                        className="px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded hover:bg-red-50"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código Empleado
                  </label>
                  <input
                    required
                    value={editWorkerForm.employee_code}
                    onChange={(e) =>
                      setEditWorkerForm({ ...editWorkerForm, employee_code: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Puesto / Rol
                  </label>
                  <select
                    value={editWorkerForm.role_type}
                    onChange={(e) =>
                      setEditWorkerForm({
                        ...editWorkerForm,
                        role_type: e.target.value as WorkerRole,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {!configuredRoles.some((r) => r.code === editWorkerForm.role_type) && (
                      <option value={editWorkerForm.role_type}>
                        {getWorkerRoleLabel(
                          editWorkerForm.role_type,
                          settings.general.worker_roles,
                        )}
                      </option>
                    )}
                    {configuredRoles.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                        {!r.active ? ' (inactivo)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nombre Completo
                </label>
                <input
                  required
                  value={editWorkerForm.full_name}
                  onChange={(e) =>
                    setEditWorkerForm({ ...editWorkerForm, full_name: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Centro de Trabajo
                </label>
                <input
                  required
                  list="admin-work-centers-list"
                  value={editWorkerForm.work_center}
                  onChange={(e) =>
                    setEditWorkerForm({ ...editWorkerForm, work_center: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
                <datalist id="admin-work-centers-list">
                  {settings.general.work_centers.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Turno Habitual
                  </label>
                  <input
                    required
                    value={editWorkerForm.scheduled_shift}
                    onChange={(e) =>
                      setEditWorkerForm({ ...editWorkerForm, scheduled_shift: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horas Contrato/Día
                  </label>
                  <input
                    required
                    type="number"
                    step="0.5"
                    min="1"
                    max="16"
                    value={editWorkerForm.daily_contract_hours}
                    onChange={(e) =>
                      setEditWorkerForm({
                        ...editWorkerForm,
                        daily_contract_hours: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nuevo PIN (opcional)
                  </label>
                  <input
                    type="password"
                    minLength={4}
                    maxLength={16}
                    value={editWorkerForm.new_pin}
                    onChange={(e) =>
                      setEditWorkerForm({ ...editWorkerForm, new_pin: e.target.value })
                    }
                    placeholder="Dejar vacío para mantener"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estado Laboral
                  </label>
                  <select
                    value={editWorkerForm.status}
                    onChange={(e) =>
                      setEditWorkerForm({
                        ...editWorkerForm,
                        status: e.target.value as any,
                        active: e.target.value === 'activo',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white font-medium"
                  >
                    <option value="activo">Activo</option>
                    <option value="baja">Baja</option>
                    <option value="baja_enfermedad">Baja por Enfermedad</option>
                    <option value="vacaciones">Vacaciones</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditWorkerTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60"
                >
                  {submitting ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: WORKER PIN RESET / ASSIGN */}
      {pinWorkerTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                PIN Portal — {pinWorkerTarget.full_name}
              </h3>
              <button
                type="button"
                onClick={() => setPinWorkerTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await handleUpdateWorker(pinWorkerTarget, {
                  new_pin: workerNewPin,
                });
                setPinWorkerTarget(null);
              }}
              className="mt-4 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nuevo PIN Personal (4–16 caracteres)
                </label>
                <input
                  required
                  type="password"
                  minLength={4}
                  maxLength={16}
                  value={workerNewPin}
                  onChange={(e) => setWorkerNewPin(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                {pinWorkerTarget.has_pin ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      await handleUpdateWorker(pinWorkerTarget, { clear_pin: true });
                      setPinWorkerTarget(null);
                    }}
                    className="px-3 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50"
                  >
                    Liberar PIN
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPinWorkerTarget(null)}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                  >
                    Guardar PIN
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
