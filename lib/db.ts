import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { hashSecret, verifySecret } from './auth';
import { DEFAULT_APP_LOGO_URL, DEFAULT_APP_NAME } from './brand';
import { sanitizeRolePermissions, sanitizeUserPermissions } from './permissions';
import { MARIADB_TABLES, sanitizeSqlIdentifier } from './mariadb-schema';
import { createInitialSeedData, DEFAULT_ERP_SETTINGS } from './seed-data';
import { computeWorkedHours } from './validation';
import type {
  AppUser,
  AppUserRole,
  AttendanceLog,
  ComplianceDeadline,
  DocumentCategory,
  DocumentEntityType,
  DocumentItem,
  ErpSettings,
  ErpSnapshot,
  FleetUnit,
  FuelMileageLog,
  MaintenanceTask,
  ProductionLog,
  StockMovement,
  Stockpile,
  StockpileZoneMapConfig,
  WorkCenterMapConfig,
  Worker,
  WorkerDirectoryItem,
  WorkerMapPin,
  WorkerPortalData,
  WorkerRoleConfig,
} from './types';

const STORE_FILE = path.join('/tmp', 'cantera_erp_mariadb_fallback.json');

interface LocalStoreInternal extends Omit<ErpSnapshot, 'storageEngine'> {
  _userPasswordHashes?: Record<number, string>;
  _workerPinHashes?: Record<number, string>;
}

declare global {
  var _mariaDbPool: Pool | undefined;
  var _mariaDbSchemaPromise: Promise<void> | undefined;
}

export function isMariaDbConfigured(): boolean {
  return Boolean(
    process.env.MARIADB_HOST &&
      process.env.MARIADB_USER &&
      process.env.MARIADB_DATABASE,
  );
}

function getPool(): Pool {
  if (!global._mariaDbPool) {
    global._mariaDbPool = mysql.createPool({
      host: process.env.MARIADB_HOST,
      port: Number(process.env.MARIADB_PORT || 3306),
      user: process.env.MARIADB_USER,
      password: process.env.MARIADB_PASSWORD || '',
      database: process.env.MARIADB_DATABASE,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      dateStrings: true,
    });
  }
  return global._mariaDbPool;
}

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function computeStockpileM3(tons: number, density: number): number {
  const safeDensity = density > 0 ? density : 1.6;
  return Math.round((Math.max(0, tons) / safeDensity) * 100) / 100;
}

function recomputeSameDayOvertimeLocal(
  store: LocalStoreInternal,
  workerId: number,
  workDate: string,
  contractHours: number,
): void {
  const dayLogs = store.attendanceLogs
    .filter((l) => l.worker_id === workerId && l.work_date === workDate)
    .sort((a, b) => a.clock_in.localeCompare(b.clock_in) || a.id - b.id);

  let accumulated = 0;
  for (const l of dayLogs) {
    if (l.status === 'ausencia' || l.worked_hours <= 0) {
      l.overtime_hours = 0;
      continue;
    }
    const prevAcc = accumulated;
    accumulated = Math.round((accumulated + l.worked_hours) * 100) / 100;
    l.overtime_hours = Math.max(
      0,
      Math.round((accumulated - Math.max(contractHours, prevAcc)) * 100) / 100,
    );
  }
}

async function recomputeSameDayOvertimeMariaDb(
  pool: Pool,
  workerId: number,
  workDate: string,
  contractHours: number,
): Promise<Map<number, number>> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT id, clock_in, worked_hours, status
     FROM attendance_logs
     WHERE worker_id = ? AND work_date = ?
     ORDER BY clock_in ASC, id ASC`,
    [workerId, workDate],
  );
  let accumulated = 0;
  const overtimeById = new Map<number, number>();
  for (const r of rows) {
    const id = toNum(r.id);
    const worked = toNum(r.worked_hours);
    const status = String(r.status);
    let ot = 0;
    if (status !== 'ausencia' && worked > 0) {
      const prevAcc = accumulated;
      accumulated = Math.round((accumulated + worked) * 100) / 100;
      ot = Math.max(
        0,
        Math.round((accumulated - Math.max(contractHours, prevAcc)) * 100) / 100,
      );
    }
    overtimeById.set(id, ot);
    await pool.execute('UPDATE attendance_logs SET overtime_hours = ? WHERE id = ?', [ot, id]);
  }
  return overtimeById;
}

function mergeSettings(raw: Partial<ErpSettings> | undefined): ErpSettings {
  const rawRoles = raw?.general?.worker_roles;
  const baseWorkerRoles =
    Array.isArray(rawRoles) && rawRoles.length > 0
      ? [...rawRoles]
      : [...DEFAULT_ERP_SETTINGS.general.worker_roles];

  // Ensure new default technical/management worker roles are present on older persisted stores
  const requiredNewRoleCodes = ['gerente_cantera', 'ingeniero_minas'];
  for (const code of requiredNewRoleCodes) {
    if (!baseWorkerRoles.some((r) => r.code === code)) {
      const def = DEFAULT_ERP_SETTINGS.general.worker_roles.find((r) => r.code === code);
      if (def) baseWorkerRoles.push({ ...def });
    }
  }
  const workerRoles = baseWorkerRoles;

  const rawLabores = raw?.general?.worker_labores;
  const workerLabores =
    Array.isArray(rawLabores) && rawLabores.length > 0
      ? rawLabores
      : DEFAULT_ERP_SETTINGS.general.worker_labores;

  const rawMaps = raw?.general?.work_center_maps;
  const workCenterMaps =
    Array.isArray(rawMaps) && rawMaps.length > 0
      ? rawMaps
      : DEFAULT_ERP_SETTINGS.general.work_center_maps ?? [];

  const rawStockpileZones = raw?.inventory?.stockpile_zones;
  const stockpileZones =
    Array.isArray(rawStockpileZones) && rawStockpileZones.length > 0
      ? rawStockpileZones
      : DEFAULT_ERP_SETTINGS.inventory.stockpile_zones;

  const rawStockpileMaps = raw?.inventory?.stockpile_zone_maps;
  const stockpileZoneMaps =
    Array.isArray(rawStockpileMaps) && rawStockpileMaps.length > 0
      ? rawStockpileMaps
      : DEFAULT_ERP_SETTINGS.inventory.stockpile_zone_maps ?? [];

  return {
    general: {
      ...DEFAULT_ERP_SETTINGS.general,
      ...(raw?.general ?? {}),
      worker_roles: workerRoles,
      worker_labores: workerLabores,
      work_center_maps: workCenterMaps,
    },
    app_config: {
      ...DEFAULT_ERP_SETTINGS.app_config,
      ...(raw?.app_config ?? {}),
      app_name: DEFAULT_APP_NAME,
      logo_url: DEFAULT_APP_LOGO_URL,
      sql: {
        ...DEFAULT_ERP_SETTINGS.app_config.sql,
        ...(raw?.app_config?.sql ?? {}),
      },
      smtp: {
        ...DEFAULT_ERP_SETTINGS.app_config.smtp,
        ...(raw?.app_config?.smtp ?? {}),
      },
    },
    inventory: {
      ...DEFAULT_ERP_SETTINGS.inventory,
      ...(raw?.inventory ?? {}),
      stockpile_zones: stockpileZones,
      stockpile_zone_maps: stockpileZoneMaps,
    },
    machinery: { ...DEFAULT_ERP_SETTINGS.machinery, ...(raw?.machinery ?? {}) },
    fleet: { ...DEFAULT_ERP_SETTINGS.fleet, ...(raw?.fleet ?? {}) },
    presence: { ...DEFAULT_ERP_SETTINGS.presence, ...(raw?.presence ?? {}) },
    role_permissions: sanitizeRolePermissions(raw?.role_permissions),
    user_permissions: sanitizeUserPermissions(raw?.user_permissions, raw?.role_permissions),
  };
}

function redactSettingsForWorker(settings: ErpSettings): ErpSettings {
  return {
    ...settings,
    role_permissions: undefined,
    user_permissions: undefined,
    app_config: {
      app_name: DEFAULT_APP_NAME,
      logo_url: DEFAULT_APP_LOGO_URL,
      sql: {
        host: '',
        port: 3306,
        database: '',
        user: '',
        use_ssl: false,
        auto_sync: settings.app_config.sql.auto_sync !== false,
      },
      smtp: {
        enabled: false,
        host: '',
        port: 587,
        encryption: 'tls',
        user: '',
        from_name: '',
        from_email: '',
        alerts_recipient_email: '',
      },
    },
  };
}

async function readLocalStore(): Promise<LocalStoreInternal> {
  try {
    const raw = await fs.readFile(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalStoreInternal>;
    const seed = createInitialSeedData();
    let changed = false;

    if (!Array.isArray(parsed.workers)) {
      parsed.workers = seed.workers;
      changed = true;
    } else {
      parsed.workers = parsed.workers.map((w) => {
        const status = w.status ?? (w.active ? 'activo' : 'baja');
        return {
          ...w,
          status,
          active: status === 'activo',
        };
      });
    }
    if (!Array.isArray(parsed.appUsers)) {
      parsed.appUsers = [];
      changed = true;
    }
    if (!parsed.settings) {
      parsed.settings = DEFAULT_ERP_SETTINGS;
      changed = true;
    } else {
      parsed.settings = mergeSettings(parsed.settings);
    }
    if (!parsed._userPasswordHashes) {
      parsed._userPasswordHashes = {};
      changed = true;
    }
    if (!parsed._workerPinHashes) {
      parsed._workerPinHashes = {};
      changed = true;
    }
    if (!Array.isArray(parsed.attendanceLogs)) {
      parsed.attendanceLogs = seed.attendanceLogs;
      changed = true;
    } else {
      parsed.attendanceLogs = parsed.attendanceLogs.map((l) => {
        const seedMatch = seed.attendanceLogs.find((s) => s.id === l.id);
        const wMatch = (parsed.workers ?? seed.workers).find((w) => w.id === l.worker_id);
        if (
          l.work_zone === undefined ||
          l.used_equipment === undefined ||
          l.role_performed === undefined
        ) {
          changed = true;
        }
        return {
          ...l,
          role_performed:
            l.role_performed ?? seedMatch?.role_performed ?? wMatch?.role_type ?? 'planta',
          labor: l.labor ?? seedMatch?.labor ?? '',
          work_zone: l.work_zone ?? seedMatch?.work_zone ?? l.work_center,
          used_equipment: l.used_equipment ?? seedMatch?.used_equipment ?? '',
          used_unit_ids: Array.isArray(l.used_unit_ids)
            ? l.used_unit_ids
            : seedMatch?.used_unit_ids ?? [],
        };
      });
    }

    if (Array.isArray(parsed.stockpiles)) {
      parsed.stockpiles = parsed.stockpiles.map((s) => {
        const seedMatch = seed.stockpiles.find((sp) => sp.id === s.id || sp.code === s.code);
        const density =
          typeof s.density_t_m3 === 'number' && s.density_t_m3 > 0
            ? s.density_t_m3
            : seedMatch?.density_t_m3 ?? 1.6;
        const m3 =
          typeof s.current_m3 === 'number' && Number.isFinite(s.current_m3)
            ? s.current_m3
            : computeStockpileM3(s.current_tons, density);
        if (s.density_t_m3 === undefined || s.current_m3 === undefined) {
          changed = true;
        }
        return {
          ...s,
          density_t_m3: density,
          current_m3: m3,
        };
      });
    }

    if (!Array.isArray(parsed.documents)) {
      parsed.documents = seed.documents;
      changed = true;
    }

    const complete: LocalStoreInternal = {
      ...seed,
      ...parsed,
      documents: parsed.documents ?? seed.documents,
      settings: mergeSettings(parsed.settings),
      _userPasswordHashes: parsed._userPasswordHashes ?? {},
      _workerPinHashes: parsed._workerPinHashes ?? {},
    };
    if (ensureDefaultAdminLocal(complete)) {
      changed = true;
    }
    if (changed) {
      await fs.writeFile(STORE_FILE, JSON.stringify(complete, null, 2), 'utf8');
    }
    return complete;
  } catch {
    const initial: LocalStoreInternal = {
      ...createInitialSeedData(),
      _userPasswordHashes: {},
      _workerPinHashes: {},
    };
    ensureDefaultAdminLocal(initial);
    await fs.writeFile(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

async function writeLocalStore(data: LocalStoreInternal): Promise<void> {
  await fs.writeFile(STORE_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function nextId(items: { id: number }[]): number {
  return items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
}

function constantTimeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ============================================================================
// Authentication, Default Admin Seed & Separate Worker PIN Access
// ============================================================================

function getDefaultAdminPassword(): string {
  const fromEnv = process.env.DEFAULT_ADMIN_PASSWORD?.trim();
  return fromEnv && fromEnv.length > 0 ? fromEnv : 'admin123';
}

function ensureDefaultAdminLocal(store: LocalStoreInternal): boolean {
  const nowIso = new Date().toISOString();
  const passwordHash = hashSecret(getDefaultAdminPassword());
  const existingAdmin = store.appUsers.find(
    (u) => u.username.toLowerCase() === 'admin',
  );
  if (existingAdmin) {
    existingAdmin.role = 'administrador';
    existingAdmin.active = true;
    store._userPasswordHashes = {
      ...(store._userPasswordHashes ?? {}),
      [existingAdmin.id]: passwordHash,
    };
  } else {
    const id = nextId(store.appUsers);
    store.appUsers.push({
      id,
      username: 'admin',
      full_name: 'Administrador Principal',
      email: '',
      role: 'administrador',
      active: true,
      last_login_at: null,
      created_at: nowIso,
    });
    store._userPasswordHashes = {
      ...(store._userPasswordHashes ?? {}),
      [id]: passwordHash,
    };
  }
  return true;
}

async function ensureDefaultAdminMariaDb(pool: Pool): Promise<void> {
  const passwordHash = hashSecret(getDefaultAdminPassword());
  const [existingRows] = await pool.execute<RowDataPacket[]>(
    "SELECT id FROM app_users WHERE LOWER(username) = 'admin' LIMIT 1",
  );
  if (existingRows.length > 0) {
    await pool.execute(
      "UPDATE app_users SET role = 'administrador', active = 1, password_hash = ? WHERE id = ?",
      [passwordHash, existingRows[0].id],
    );
  } else {
    await pool.execute(
      `INSERT INTO app_users (username, full_name, email, role, password_hash, active)
       VALUES ('admin', 'Administrador Principal', '', 'administrador', ?, 1)`,
      [passwordHash],
    );
  }
}

export async function getAuthBootstrapStatus(): Promise<{
  storageEngine: 'mariadb' | 'local-preview';
  hasAdminConfigured: boolean;
  envPasscodeActive: boolean;
  companyName: string;
  companyLogoUrl: string;
  appName: string;
  appLogoUrl: string;
}> {
  const envPasscodeActive = Boolean(
    process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0,
  );

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const hasAdminInDb = store.appUsers.some(
      (u) =>
        u.role === 'administrador' &&
        u.active &&
        Boolean(store._userPasswordHashes?.[u.id]),
    );
    return {
      storageEngine: 'local-preview',
      hasAdminConfigured: envPasscodeActive || hasAdminInDb,
      envPasscodeActive,
      companyName: store.settings.general.company_name,
      companyLogoUrl: store.settings.general.company_logo_url || '',
      appName: DEFAULT_APP_NAME,
      appLogoUrl: DEFAULT_APP_LOGO_URL,
    };
  }

  await ensureMariaDbSchemaOnce();
  const pool = getPool();
  await ensureDefaultAdminMariaDb(pool);
  const [adminRows] = await pool.execute<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM app_users WHERE role = 'administrador' AND active = 1 AND password_hash <> ''",
  );
  let companyName = DEFAULT_ERP_SETTINGS.general.company_name;
  let companyLogoUrl = DEFAULT_ERP_SETTINGS.general.company_logo_url || '';
  try {
    const [settingsRows] = await pool.execute<RowDataPacket[]>(
      'SELECT settings_json FROM erp_settings WHERE id = 1',
    );
    if (settingsRows.length > 0) {
      const parsed = mergeSettings(JSON.parse(String(settingsRows[0].settings_json)));
      companyName = parsed.general.company_name;
      companyLogoUrl = parsed.general.company_logo_url || '';
    }
  } catch {
    // fallback to default branding
  }
  const hasAdminInDb = toNum(adminRows[0]?.cnt, 0) > 0;
  return {
    storageEngine: 'mariadb',
    hasAdminConfigured: envPasscodeActive || hasAdminInDb,
    envPasscodeActive,
    companyName,
    companyLogoUrl,
    appName: DEFAULT_APP_NAME,
    appLogoUrl: DEFAULT_APP_LOGO_URL,
  };
}

export async function setupInitialAdmin(input: {
  username: string;
  full_name: string;
  email: string;
  password: string;
}): Promise<AppUser> {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (envPasscode) {
    throw new Error('La configuración inicial está bloqueada porque ADMIN_PASSCODE está definido en el servidor.');
  }

  const passwordHash = hashSecret(input.password);
  const nowIso = new Date().toISOString();

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const alreadyExists = store.appUsers.some(
      (u) =>
        u.role === 'administrador' &&
        u.active &&
        Boolean(store._userPasswordHashes?.[u.id]),
    );
    if (alreadyExists) {
      throw new Error('Ya existe un administrador configurado.');
    }
    const id = nextId(store.appUsers);
    const user: AppUser = {
      id,
      username: input.username.toLowerCase(),
      full_name: input.full_name,
      email: input.email,
      role: 'administrador',
      active: true,
      last_login_at: nowIso,
      created_at: nowIso,
    };
    store.appUsers.push(user);
    store._userPasswordHashes = { ...(store._userPasswordHashes ?? {}), [id]: passwordHash };
    await writeLocalStore(store);
    return user;
  }

  const pool = getPool();
  const [adminRows] = await pool.execute<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM app_users WHERE role = 'administrador' AND active = 1 AND password_hash <> ''",
  );
  if (toNum(adminRows[0]?.cnt, 0) > 0) {
    throw new Error('Ya existe un administrador configurado.');
  }
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO app_users (username, full_name, email, role, password_hash, active, last_login_at)
     VALUES (?, ?, ?, 'administrador', ?, 1, NOW())`,
    [input.username.toLowerCase(), input.full_name, input.email, passwordHash],
  );
  return {
    id: res.insertId,
    username: input.username.toLowerCase(),
    full_name: input.full_name,
    email: input.email,
    role: 'administrador',
    active: true,
    last_login_at: nowIso,
    created_at: nowIso,
  };
}

export async function authenticateErpUser(
  username: string,
  password: string,
): Promise<AppUser | null> {
  const cleanUsername = username.trim().toLowerCase();
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();

  // Configured ADMIN_PASSCODE always acts as master admin credential override
  if (envPasscode && (cleanUsername === 'admin' || cleanUsername === 'administrador')) {
    if (constantTimeStringMatch(password, envPasscode)) {
      return {
        id: 0,
        username: cleanUsername,
        full_name: 'Administrador Principal',
        email: '',
        role: 'administrador',
        active: true,
        last_login_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
    }
  }

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const user = store.appUsers.find(
      (u) => u.username.toLowerCase() === cleanUsername && u.active,
    );
    if (!user) return null;
    const storedHash = store._userPasswordHashes?.[user.id];
    if (!storedHash || !verifySecret(password, storedHash)) {
      return null;
    }
    user.last_login_at = new Date().toISOString();
    await writeLocalStore(store);
    return user;
  }

  await ensureMariaDbSchemaOnce();
  const pool = getPool();
  await ensureDefaultAdminMariaDb(pool);
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM app_users WHERE LOWER(username) = ? AND active = 1 LIMIT 1',
    [cleanUsername],
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  const storedHash = String(r.password_hash || '');
  if (!verifySecret(password, storedHash)) return null;

  await pool.execute('UPDATE app_users SET last_login_at = NOW() WHERE id = ?', [r.id]);
  return {
    id: toNum(r.id),
    username: String(r.username),
    full_name: String(r.full_name),
    email: String(r.email || ''),
    role: r.role as AppUserRole,
    active: Boolean(r.active),
    last_login_at: new Date().toISOString(),
    created_at: String(r.created_at || ''),
  };
}

export async function getPublicWorkerDirectory(): Promise<{
  storageEngine: 'mariadb' | 'local-preview';
  companyName: string;
  companyLogoUrl: string;
  appName: string;
  appLogoUrl: string;
  workerRoles: WorkerRoleConfig[];
  workers: WorkerDirectoryItem[];
}> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    return {
      storageEngine: 'local-preview',
      companyName: store.settings.general.company_name,
      companyLogoUrl: store.settings.general.company_logo_url || '',
      appName: DEFAULT_APP_NAME,
      appLogoUrl: DEFAULT_APP_LOGO_URL,
      workerRoles: store.settings.general.worker_roles,
      workers: store.workers
        .filter((w) => w.active)
        .map((w) => ({
          id: w.id,
          employee_code: w.employee_code,
          full_name: w.full_name,
          role_type: w.role_type,
          work_center: w.work_center,
          photo_url: w.photo_url || '',
          has_pin: Boolean(store._workerPinHashes?.[w.id]),
        })),
    };
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT id, employee_code, full_name, role_type, work_center, photo_url, pin_hash FROM workers WHERE active = 1 ORDER BY id ASC',
  );
  let companyName = DEFAULT_ERP_SETTINGS.general.company_name;
  let companyLogoUrl = DEFAULT_ERP_SETTINGS.general.company_logo_url || '';
  let workerRoles = DEFAULT_ERP_SETTINGS.general.worker_roles;
  try {
    const [settingsRows] = await pool.execute<RowDataPacket[]>(
      'SELECT settings_json FROM erp_settings WHERE id = 1',
    );
    if (settingsRows.length > 0) {
      const parsed = mergeSettings(JSON.parse(String(settingsRows[0].settings_json)));
      companyName = parsed.general.company_name;
      companyLogoUrl = parsed.general.company_logo_url || '';
      workerRoles = parsed.general.worker_roles;
    }
  } catch {
    // default
  }

  return {
    storageEngine: 'mariadb',
    companyName,
    companyLogoUrl,
    appName: DEFAULT_APP_NAME,
    appLogoUrl: DEFAULT_APP_LOGO_URL,
    workerRoles,
    workers: rows.map((r) => ({
      id: toNum(r.id),
      employee_code: String(r.employee_code),
      full_name: String(r.full_name),
      role_type: r.role_type as Worker['role_type'],
      work_center: String(r.work_center),
      photo_url: r.photo_url ? String(r.photo_url) : '',
      has_pin: Boolean(r.pin_hash && String(r.pin_hash).length > 0),
    })),
  };
}

export async function claimWorkerInitialPin(
  workerId: number,
  pin: string,
): Promise<Worker | null> {
  const pinHash = hashSecret(pin);

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const worker = store.workers.find((w) => w.id === workerId && w.active);
    if (!worker) return null;
    if (store._workerPinHashes?.[workerId]) {
      throw new Error('Este trabajador ya tiene un PIN configurado. Solicite al administrador un restablecimiento.');
    }
    store._workerPinHashes = { ...(store._workerPinHashes ?? {}), [workerId]: pinHash };
    await writeLocalStore(store);
    return { ...worker, has_pin: true };
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM workers WHERE id = ? AND active = 1 LIMIT 1',
    [workerId],
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  if (r.pin_hash && String(r.pin_hash).length > 0) {
    throw new Error('Este trabajador ya tiene un PIN configurado. Solicite al administrador un restablecimiento.');
  }
  await pool.execute('UPDATE workers SET pin_hash = ? WHERE id = ?', [pinHash, workerId]);
  return {
    id: toNum(r.id),
    employee_code: String(r.employee_code),
    full_name: String(r.full_name),
    role_type: r.role_type as Worker['role_type'],
    work_center: String(r.work_center),
    scheduled_shift: String(r.scheduled_shift),
    daily_contract_hours: toNum(r.daily_contract_hours, 8),
    photo_url: r.photo_url ? String(r.photo_url) : '',
    active: Boolean(r.active),
    status: (r.status || (Boolean(r.active) ? 'activo' : 'baja')) as Worker['status'],
    has_pin: true,
  };
}

export async function authenticateWorker(
  workerIdOrCode: string | number,
  pin: string,
): Promise<Worker | null> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const worker = store.workers.find(
      (w) =>
        w.active &&
        (w.id === Number(workerIdOrCode) ||
          w.employee_code.toUpperCase() === String(workerIdOrCode).trim().toUpperCase()),
    );
    if (!worker) return null;
    const storedHash = store._workerPinHashes?.[worker.id];
    if (!storedHash || !verifySecret(pin, storedHash)) return null;
    return { ...worker, has_pin: true };
  }

  const pool = getPool();
  const idNum = Number(workerIdOrCode);
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM workers WHERE active = 1 AND (id = ? OR UPPER(employee_code) = ?) LIMIT 1',
    [Number.isFinite(idNum) ? idNum : -1, String(workerIdOrCode).trim().toUpperCase()],
  );
  if (rows.length === 0) return null;
  const r = rows[0];
  const storedHash = String(r.pin_hash || '');
  if (!verifySecret(pin, storedHash)) return null;
  return {
    id: toNum(r.id),
    employee_code: String(r.employee_code),
    full_name: String(r.full_name),
    role_type: r.role_type as Worker['role_type'],
    work_center: String(r.work_center),
    scheduled_shift: String(r.scheduled_shift),
    daily_contract_hours: toNum(r.daily_contract_hours, 8),
    photo_url: r.photo_url ? String(r.photo_url) : '',
    active: Boolean(r.active),
    status: (r.status || (Boolean(r.active) ? 'activo' : 'baja')) as Worker['status'],
    has_pin: true,
  };
}

export async function getWorkerPortalData(workerId: number): Promise<WorkerPortalData | null> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const worker = store.workers.find((w) => w.id === workerId && w.active);
    if (!worker) return null;
    return {
      storageEngine: 'local-preview',
      worker: { ...worker, has_pin: Boolean(store._workerPinHashes?.[worker.id]) },
      fleetUnits: store.fleetUnits
        .filter((u) => u.status !== 'baja')
        .map((u) => ({
          id: u.id,
          internal_code: u.internal_code,
          category: u.category,
          brand_model: u.brand_model,
          license_plate: u.license_plate,
          quarry_zone: u.quarry_zone,
          status: u.status,
        })),
      logs: store.attendanceLogs.filter((l) => l.worker_id === workerId),
      settings: redactSettingsForWorker(store.settings),
    };
  }

  const pool = getPool();
  const [wRows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM workers WHERE id = ? AND active = 1 LIMIT 1',
    [workerId],
  );
  if (wRows.length === 0) return null;
  const wr = wRows[0];
  const [fleetRows] = await pool.execute<RowDataPacket[]>(
    "SELECT id, internal_code, category, brand_model, license_plate, quarry_zone, status FROM fleet_units WHERE status <> 'baja' ORDER BY id ASC",
  );
  const [logRows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM attendance_logs WHERE worker_id = ? ORDER BY work_date DESC, clock_in DESC, id DESC LIMIT 120',
    [workerId],
  );
  let settings = DEFAULT_ERP_SETTINGS;
  try {
    const [settingsRows] = await pool.execute<RowDataPacket[]>(
      'SELECT settings_json FROM erp_settings WHERE id = 1',
    );
    if (settingsRows.length > 0) {
      settings = mergeSettings(JSON.parse(String(settingsRows[0].settings_json)));
    }
  } catch {
    // default
  }

  return {
    storageEngine: 'mariadb',
    worker: {
      id: toNum(wr.id),
      employee_code: String(wr.employee_code),
      full_name: String(wr.full_name),
      role_type: wr.role_type as Worker['role_type'],
      work_center: String(wr.work_center),
      scheduled_shift: String(wr.scheduled_shift),
      daily_contract_hours: toNum(wr.daily_contract_hours, 8),
      photo_url: wr.photo_url ? String(wr.photo_url) : '',
      active: Boolean(wr.active),
      status: (wr.status || (Boolean(wr.active) ? 'activo' : 'baja')) as Worker['status'],
      has_pin: Boolean(wr.pin_hash),
    },
    fleetUnits: fleetRows.map((r) => ({
      id: toNum(r.id),
      internal_code: String(r.internal_code),
      category: r.category as FleetUnit['category'],
      brand_model: String(r.brand_model),
      license_plate: String(r.license_plate),
      quarry_zone: String(r.quarry_zone),
      status: r.status as FleetUnit['status'],
    })),
    logs: logRows.map((r) => ({
      id: toNum(r.id),
      worker_id: toNum(r.worker_id),
      work_date: String(r.work_date),
      work_center: String(r.work_center),
      role_performed: (r.role_performed || 'planta') as AttendanceLog['role_performed'],
      labor: String(r.labor || ''),
      work_zone: String(r.work_zone || ''),
      used_equipment: String(r.used_equipment || ''),
      used_unit_ids: String(r.used_unit_ids || '')
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n > 0),
      shift_label: String(r.shift_label),
      clock_in: String(r.clock_in),
      clock_out: r.clock_out ? String(r.clock_out) : null,
      break_minutes: toNum(r.break_minutes),
      worked_hours: toNum(r.worked_hours),
      overtime_hours: toNum(r.overtime_hours),
      status: r.status as AttendanceLog['status'],
      notes: String(r.notes || ''),
    })),
    settings: redactSettingsForWorker(settings),
  };
}

// ============================================================================
// ERP Snapshot (with role-aware user visibility and zero secret leakage)
// ============================================================================

export async function getErpSnapshot(includeUsers = false): Promise<ErpSnapshot> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    return {
      storageEngine: 'local-preview',
      stockpiles: store.stockpiles,
      stockMovements: store.stockMovements,
      productionLogs: store.productionLogs,
      fleetUnits: store.fleetUnits,
      maintenanceTasks: store.maintenanceTasks,
      complianceDeadlines: store.complianceDeadlines,
      fuelMileageLogs: store.fuelMileageLogs,
      workers: store.workers.map((w) => ({
        ...w,
        has_pin: Boolean(store._workerPinHashes?.[w.id]),
      })),
      attendanceLogs: store.attendanceLogs,
      documents: store.documents ?? [],
      appUsers: includeUsers ? store.appUsers : [],
      settings: includeUsers ? store.settings : redactSettingsForWorker(store.settings),
    };
  }

  await ensureMariaDbSchemaOnce();
  const pool = getPool();
  try {
    const [
      [stockpileRows],
      [movementRows],
      [productionRows],
      [fleetRows],
      [maintRows],
      [deadlineRows],
      [fuelRows],
      [workerRows],
      [attendanceRows],
    ] = await Promise.all([
      pool.execute<RowDataPacket[]>('SELECT * FROM stockpiles ORDER BY id ASC'),
      pool.execute<RowDataPacket[]>('SELECT * FROM stock_movements ORDER BY movement_date DESC, id DESC LIMIT 120'),
      pool.execute<RowDataPacket[]>('SELECT * FROM production_logs ORDER BY production_date DESC, id DESC LIMIT 120'),
      pool.execute<RowDataPacket[]>('SELECT * FROM fleet_units ORDER BY id ASC'),
      pool.execute<RowDataPacket[]>('SELECT * FROM maintenance_tasks ORDER BY scheduled_date DESC, id DESC LIMIT 200'),
      pool.execute<RowDataPacket[]>('SELECT * FROM compliance_deadlines ORDER BY due_date ASC, id ASC'),
      pool.execute<RowDataPacket[]>('SELECT * FROM fuel_mileage_logs ORDER BY log_date DESC, id DESC LIMIT 250'),
      pool.execute<RowDataPacket[]>('SELECT * FROM workers ORDER BY id ASC'),
      pool.execute<RowDataPacket[]>('SELECT * FROM attendance_logs ORDER BY work_date DESC, clock_in DESC, id DESC LIMIT 300'),
    ]);

    let documentRows: RowDataPacket[] = [];
    try {
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT * FROM documents ORDER BY issue_date DESC, id DESC',
      );
      documentRows = rows;
    } catch {
      documentRows = [];
    }

    let appUsers: AppUser[] = [];
    if (includeUsers) {
      const [userRows] = await pool.execute<RowDataPacket[]>(
        'SELECT id, username, full_name, email, role, active, last_login_at, created_at FROM app_users ORDER BY id ASC',
      );
      appUsers = userRows.map((r) => ({
        id: toNum(r.id),
        username: String(r.username),
        full_name: String(r.full_name),
        email: String(r.email || ''),
        role: r.role as AppUserRole,
        active: Boolean(r.active),
        last_login_at: r.last_login_at ? String(r.last_login_at) : null,
        created_at: String(r.created_at || ''),
      }));
    }

    let settings = DEFAULT_ERP_SETTINGS;
    try {
      const [settingsRows] = await pool.execute<RowDataPacket[]>(
        'SELECT settings_json FROM erp_settings WHERE id = 1',
      );
      if (settingsRows.length > 0) {
        settings = mergeSettings(JSON.parse(String(settingsRows[0].settings_json)));
      }
    } catch {
      // fallback default settings
    }

    return {
      storageEngine: 'mariadb',
      stockpiles: stockpileRows.map((r) => {
        const currentTons = toNum(r.current_tons);
        const density = toNum(r.density_t_m3, 1.6) || 1.6;
        const rawM3 = r.current_m3 !== undefined && r.current_m3 !== null ? toNum(r.current_m3) : -1;
        return {
          id: toNum(r.id),
          code: String(r.code),
          material_name: String(r.material_name),
          granulometry: String(r.granulometry),
          zone_location: String(r.zone_location),
          current_tons: currentTons,
          density_t_m3: density,
          current_m3: rawM3 >= 0 ? rawM3 : computeStockpileM3(currentTons, density),
          max_capacity_tons: toNum(r.max_capacity_tons),
          min_alert_tons: toNum(r.min_alert_tons),
          unit_price_eur: toNum(r.unit_price_eur),
          unit_cost_eur: toNum(r.unit_cost_eur),
          updated_at: String(r.updated_at || ''),
        };
      }),
      stockMovements: movementRows.map((r) => ({
        id: toNum(r.id),
        stockpile_id: toNum(r.stockpile_id),
        movement_type: r.movement_type as StockMovement['movement_type'],
        tons: toNum(r.tons),
        reference_doc: String(r.reference_doc),
        destination_or_source: String(r.destination_or_source),
        movement_date: String(r.movement_date),
        notes: String(r.notes || ''),
        created_at: String(r.created_at || ''),
      })),
      productionLogs: productionRows.map((r) => ({
        id: toNum(r.id),
        batch_code: String(r.batch_code),
        production_date: String(r.production_date),
        shift: r.shift as ProductionLog['shift'],
        stockpile_id: toNum(r.stockpile_id),
        primary_machine: String(r.primary_machine),
        tons_produced: toNum(r.tons_produced),
        operating_hours: toNum(r.operating_hours),
        energy_cost_eur: toNum(r.energy_cost_eur),
        blasting_cost_eur: toNum(r.blasting_cost_eur),
        wear_parts_cost_eur: toNum(r.wear_parts_cost_eur),
        labor_cost_eur: toNum(r.labor_cost_eur),
        maintenance_alloc_eur: toNum(r.maintenance_alloc_eur),
        notes: String(r.notes || ''),
        created_at: String(r.created_at || ''),
      })),
      fleetUnits: fleetRows.map((r) => ({
        id: toNum(r.id),
        internal_code: String(r.internal_code),
        category: r.category as FleetUnit['category'],
        brand_model: String(r.brand_model),
        license_plate: String(r.license_plate),
        vin_chassis: String(r.vin_chassis),
        year: toNum(r.year),
        assigned_driver: String(r.assigned_driver),
        quarry_zone: String(r.quarry_zone),
        status: r.status as FleetUnit['status'],
        current_km: toNum(r.current_km),
        current_hours: toNum(r.current_hours),
        fuel_type: r.fuel_type as FleetUnit['fuel_type'],
        acquisition_date: String(r.acquisition_date),
        image_url: String(r.image_url || ''),
        daily_notes: String(r.daily_notes || ''),
        contract_provider: r.contract_provider ? String(r.contract_provider) : undefined,
        contract_start_date: r.contract_start_date ? String(r.contract_start_date).slice(0, 10) : undefined,
        contract_end_date: r.contract_end_date ? String(r.contract_end_date).slice(0, 10) : undefined,
        contract_rate_eur:
          r.contract_rate_eur !== undefined && r.contract_rate_eur !== null
            ? toNum(r.contract_rate_eur)
            : undefined,
        contract_billing_unit: r.contract_billing_unit
          ? (r.contract_billing_unit as FleetUnit['contract_billing_unit'])
          : undefined,
        includes_driver:
          r.includes_driver !== undefined && r.includes_driver !== null
            ? Boolean(r.includes_driver)
            : undefined,
        includes_fuel:
          r.includes_fuel !== undefined && r.includes_fuel !== null
            ? Boolean(r.includes_fuel)
            : undefined,
        includes_repairs:
          r.includes_repairs !== undefined && r.includes_repairs !== null
            ? Boolean(r.includes_repairs)
            : undefined,
        contract_notes: r.contract_notes ? String(r.contract_notes) : undefined,
        updated_at: String(r.updated_at || ''),
      })),
      maintenanceTasks: maintRows.map((r) => ({
        id: toNum(r.id),
        unit_id: toNum(r.unit_id),
        task_type: r.task_type as MaintenanceTask['task_type'],
        title: String(r.title),
        description: String(r.description),
        status: r.status as MaintenanceTask['status'],
        priority: r.priority as MaintenanceTask['priority'],
        scheduled_date: String(r.scheduled_date),
        completed_date: r.completed_date ? String(r.completed_date) : null,
        odometer_km: toNum(r.odometer_km),
        engine_hours: toNum(r.engine_hours),
        parts_cost_eur: toNum(r.parts_cost_eur),
        labor_cost_eur: toNum(r.labor_cost_eur),
        workshop_provider: String(r.workshop_provider),
        created_at: String(r.created_at || ''),
      })),
      complianceDeadlines: deadlineRows.map((r) => ({
        id: toNum(r.id),
        unit_id: toNum(r.unit_id),
        deadline_type: r.deadline_type as ComplianceDeadline['deadline_type'],
        reference_number: String(r.reference_number),
        issuer: String(r.issuer),
        due_date: String(r.due_date),
        alert_days_before: toNum(r.alert_days_before, 30),
        annual_cost_eur: toNum(r.annual_cost_eur),
        status: r.status as ComplianceDeadline['status'],
        notes: String(r.notes || ''),
      })),
      fuelMileageLogs: fuelRows.map((r) => ({
        id: toNum(r.id),
        unit_id: toNum(r.unit_id),
        log_date: String(r.log_date),
        odometer_km: toNum(r.odometer_km),
        km_traveled: toNum(r.km_traveled),
        engine_hours: toNum(r.engine_hours),
        hours_worked: toNum(r.hours_worked),
        fuel_liters: toNum(r.fuel_liters),
        fuel_price_eur_l: toNum(r.fuel_price_eur_l),
        total_fuel_cost_eur: toNum(r.total_fuel_cost_eur),
        other_expense_eur: toNum(r.other_expense_eur),
        driver_name: String(r.driver_name),
        notes: String(r.notes || ''),
      })),
      workers: workerRows.map((r) => ({
        id: toNum(r.id),
        employee_code: String(r.employee_code),
        full_name: String(r.full_name),
        role_type: r.role_type as Worker['role_type'],
        work_center: String(r.work_center),
        scheduled_shift: String(r.scheduled_shift),
        daily_contract_hours: toNum(r.daily_contract_hours, 8),
        photo_url: r.photo_url ? String(r.photo_url) : '',
        active: Boolean(r.active),
        status: (r.status || (Boolean(r.active) ? 'activo' : 'baja')) as Worker['status'],
        has_pin: Boolean(r.pin_hash && String(r.pin_hash).length > 0),
      })),
      attendanceLogs: attendanceRows.map((r) => ({
        id: toNum(r.id),
        worker_id: toNum(r.worker_id),
        work_date: String(r.work_date),
        work_center: String(r.work_center),
        role_performed: (r.role_performed || 'planta') as AttendanceLog['role_performed'],
        labor: String(r.labor || ''),
        work_zone: String(r.work_zone || ''),
        used_equipment: String(r.used_equipment || ''),
        used_unit_ids: String(r.used_unit_ids || '')
          .split(',')
          .map((x) => Number(x.trim()))
          .filter((n) => Number.isFinite(n) && n > 0),
        shift_label: String(r.shift_label),
        clock_in: String(r.clock_in),
        clock_out: r.clock_out ? String(r.clock_out) : null,
        break_minutes: toNum(r.break_minutes),
        worked_hours: toNum(r.worked_hours),
        overtime_hours: toNum(r.overtime_hours),
        status: r.status as AttendanceLog['status'],
        notes: String(r.notes || ''),
      })),
      documents: documentRows.map((r) => ({
        id: toNum(r.id),
        title: String(r.title),
        category: (r.category || 'Calidad') as DocumentCategory,
        entity_type: (r.entity_type || 'cantera') as DocumentEntityType,
        entity_id: r.entity_id !== undefined && r.entity_id !== null ? toNum(r.entity_id) : undefined,
        entity_name: String(r.entity_name || ''),
        file_url: r.file_url ? String(r.file_url) : undefined,
        file_name: String(r.file_name || 'documento.pdf'),
        file_size_kb: toNum(r.file_size_kb, 0),
        issue_date: String(r.issue_date || ''),
        expiry_date: r.expiry_date ? String(r.expiry_date) : null,
        tags: String(r.tags || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        notes: String(r.notes || ''),
        uploaded_by: String(r.uploaded_by || 'Administrador'),
        created_at: String(r.created_at || ''),
      })),
      appUsers,
      settings: includeUsers ? settings : redactSettingsForWorker(settings),
    };
  } catch (error) {
    console.error('MariaDB query error:', error);
    throw new Error('Error al consultar la base de datos MariaDB', { cause: error });
  }
}

// ============================================================================
// Admin Management: App Users, Workers (separate), and Section Settings
// ============================================================================

export async function createAppUser(input: {
  username: string;
  full_name: string;
  email: string;
  role: AppUserRole;
  password: string;
  active: boolean;
}): Promise<AppUser> {
  const cleanUsername = input.username.trim().toLowerCase();
  const passwordHash = hashSecret(input.password);
  const nowIso = new Date().toISOString();

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    if (store.appUsers.some((u) => u.username.toLowerCase() === cleanUsername)) {
      throw new Error('Ya existe un usuario con ese identificador.');
    }
    const id = nextId(store.appUsers);
    const user: AppUser = {
      id,
      username: cleanUsername,
      full_name: input.full_name,
      email: input.email,
      role: input.role,
      active: input.active,
      last_login_at: null,
      created_at: nowIso,
    };
    store.appUsers.push(user);
    store._userPasswordHashes = { ...(store._userPasswordHashes ?? {}), [id]: passwordHash };
    await writeLocalStore(store);
    return user;
  }

  const pool = getPool();
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO app_users (username, full_name, email, role, password_hash, active)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [cleanUsername, input.full_name, input.email, input.role, passwordHash, input.active ? 1 : 0],
  );
  return {
    id: res.insertId,
    username: cleanUsername,
    full_name: input.full_name,
    email: input.email,
    role: input.role,
    active: input.active,
    last_login_at: null,
    created_at: nowIso,
  };
}

export async function updateAppUser(
  id: number,
  patch: {
    username?: string;
    full_name?: string;
    email?: string;
    role?: AppUserRole;
    active?: boolean;
    new_password?: string;
  },
): Promise<AppUser> {
  const cleanUsername =
    patch.username !== undefined ? patch.username.trim().toLowerCase() : undefined;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const user = store.appUsers.find((u) => u.id === id);
    if (!user) throw new Error('Usuario de aplicación no encontrado.');
    if (cleanUsername) {
      const duplicate = store.appUsers.some(
        (u) => u.id !== id && u.username.toLowerCase() === cleanUsername,
      );
      if (duplicate) throw new Error('Ya existe otro usuario con ese identificador.');
      user.username = cleanUsername;
    }
    if (patch.full_name !== undefined) user.full_name = patch.full_name;
    if (patch.email !== undefined) user.email = patch.email;
    if (patch.role !== undefined) user.role = patch.role;
    if (patch.active !== undefined) user.active = patch.active;
    if (patch.new_password && patch.new_password.trim().length >= 4) {
      store._userPasswordHashes = {
        ...(store._userPasswordHashes ?? {}),
        [id]: hashSecret(patch.new_password.trim()),
      };
    }
    await writeLocalStore(store);
    return user;
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM app_users WHERE id = ?', [id]);
  if (rows.length === 0) throw new Error('Usuario de aplicación no encontrado.');
  const cur = rows[0];
  const nextUsername = cleanUsername || String(cur.username);
  if (nextUsername !== String(cur.username).toLowerCase()) {
    const [dupRows] = await pool.execute<RowDataPacket[]>(
      'SELECT id FROM app_users WHERE LOWER(username) = ? AND id <> ? LIMIT 1',
      [nextUsername, id],
    );
    if (dupRows.length > 0) throw new Error('Ya existe otro usuario con ese identificador.');
  }
  const merged = {
    username: nextUsername,
    full_name: patch.full_name ?? String(cur.full_name),
    email: patch.email ?? String(cur.email || ''),
    role: patch.role ?? (cur.role as AppUserRole),
    active: patch.active ?? Boolean(cur.active),
  };
  const passwordHash =
    patch.new_password && patch.new_password.trim().length >= 4
      ? hashSecret(patch.new_password.trim())
      : String(cur.password_hash);

  await pool.execute(
    'UPDATE app_users SET username = ?, full_name = ?, email = ?, role = ?, active = ?, password_hash = ? WHERE id = ?',
    [
      merged.username,
      merged.full_name,
      merged.email,
      merged.role,
      merged.active ? 1 : 0,
      passwordHash,
      id,
    ],
  );
  return {
    id,
    username: merged.username,
    full_name: merged.full_name,
    email: merged.email,
    role: merged.role,
    active: merged.active,
    last_login_at: cur.last_login_at ? String(cur.last_login_at) : null,
    created_at: String(cur.created_at || ''),
  };
}

export async function updateErpSettings(nextSettings: ErpSettings): Promise<ErpSettings> {
  const clean = mergeSettings(nextSettings);
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.settings = clean;
    await writeLocalStore(store);
    return clean;
  }

  const pool = getPool();
  await pool.execute(
    `INSERT INTO erp_settings (id, settings_json)
     VALUES (1, ?)
     ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json)`,
    [JSON.stringify(clean)],
  );
  return clean;
}

export async function getErpSettings(): Promise<ErpSettings> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    return mergeSettings(store.settings);
  }
  const pool = getPool();
  try {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT settings_json FROM erp_settings WHERE id = 1',
    );
    if (rows.length > 0) {
      return mergeSettings(JSON.parse(String(rows[0].settings_json)));
    }
  } catch {
    // fallback default
  }
  return mergeSettings(undefined);
}

export async function saveWorkCenterMap(
  config: WorkCenterMapConfig,
): Promise<WorkCenterMapConfig[]> {
  const current = await getErpSettings();
  const existing = current.general.work_center_maps ?? [];
  const nextEntry: WorkCenterMapConfig = {
    ...config,
    updated_at: new Date().toISOString(),
  };
  const idx = existing.findIndex((m) => m.work_center === config.work_center);
  const nextMaps =
    idx >= 0
      ? existing.map((m, i) => (i === idx ? nextEntry : m))
      : [...existing, nextEntry];

  const updated = await updateErpSettings({
    ...current,
    general: {
      ...current.general,
      work_center_maps: nextMaps,
    },
  });
  return updated.general.work_center_maps ?? nextMaps;
}

export async function saveWorkCenterWorkerPins(
  workCenter: string,
  workerPins: WorkerMapPin[],
): Promise<WorkCenterMapConfig[]> {
  const current = await getErpSettings();
  const existing = current.general.work_center_maps ?? [];
  const idx = existing.findIndex((m) => m.work_center === workCenter);
  const base: WorkCenterMapConfig =
    idx >= 0
      ? existing[idx]
      : {
          work_center: workCenter,
          photo_url: '',
          zones: [],
          worker_pins: [],
        };
  const nextEntry: WorkCenterMapConfig = {
    ...base,
    worker_pins: workerPins,
    updated_at: new Date().toISOString(),
  };
  const nextMaps =
    idx >= 0
      ? existing.map((m, i) => (i === idx ? nextEntry : m))
      : [...existing, nextEntry];

  const updated = await updateErpSettings({
    ...current,
    general: {
      ...current.general,
      work_center_maps: nextMaps,
    },
  });
  return updated.general.work_center_maps ?? nextMaps;
}

export async function saveStockpileZoneMap(
  config: StockpileZoneMapConfig,
): Promise<StockpileZoneMapConfig[]> {
  const current = await getErpSettings();
  const existing = current.inventory.stockpile_zone_maps ?? [];
  const nextEntry: StockpileZoneMapConfig = {
    ...config,
    updated_at: new Date().toISOString(),
  };
  const idx = existing.findIndex((m) => m.stockpile_zone === config.stockpile_zone);
  const nextMaps =
    idx >= 0
      ? existing.map((m, i) => (i === idx ? nextEntry : m))
      : [...existing, nextEntry];

  const updated = await updateErpSettings({
    ...current,
    inventory: {
      ...current.inventory,
      stockpile_zone_maps: nextMaps,
    },
  });
  return updated.inventory.stockpile_zone_maps ?? nextMaps;
}

export function getServerConnectionStatus(): {
  storageEngine: 'mariadb' | 'local-preview';
  sqlEnvConfigured: boolean;
  sqlPasswordSet: boolean;
  smtpEnvConfigured: boolean;
  smtpPasswordSet: boolean;
} {
  return {
    storageEngine: isMariaDbConfigured() ? 'mariadb' : 'local-preview',
    sqlEnvConfigured: isMariaDbConfigured(),
    sqlPasswordSet: Boolean(process.env.MARIADB_PASSWORD && process.env.MARIADB_PASSWORD.length > 0),
    smtpEnvConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
    smtpPasswordSet: Boolean(process.env.SMTP_PASSWORD && process.env.SMTP_PASSWORD.length > 0),
  };
}

export async function testActiveMariaDbConnection(): Promise<{
  ok: boolean;
  storageEngine: 'mariadb' | 'local-preview';
  latencyMs: number;
  message: string;
}> {
  if (!isMariaDbConfigured()) {
    return {
      ok: false,
      storageEngine: 'local-preview',
      latencyMs: 0,
      message:
        'Variables MARIADB_HOST, MARIADB_USER y MARIADB_DATABASE no definidas en el servidor. Operando en modo vista previa local.',
    };
  }
  const start = Date.now();
  try {
    const pool = getPool();
    await pool.execute('SELECT 1 AS ok');
    return {
      ok: true,
      storageEngine: 'mariadb',
      latencyMs: Date.now() - start,
      message: 'Conexión verificada correctamente con el servidor MariaDB.',
    };
  } catch (error) {
    console.error('MariaDB health check failed:', error);
    return {
      ok: false,
      storageEngine: 'mariadb',
      latencyMs: Date.now() - start,
      message: 'No se pudo establecer conexión con el servidor MariaDB configurado en el host.',
    };
  }
}

export interface MariaDbTableStatusItem {
  name: string;
  label: string;
  description: string;
  exists: boolean;
  rows: number;
}

export interface MariaDbSchemaStatusResult {
  ok: boolean;
  storageEngine: 'mariadb' | 'local-preview';
  sqlEnvConfigured: boolean;
  target: {
    host: string;
    port: number;
    database: string;
    user: string;
  };
  tables: MariaDbTableStatusItem[];
  createdCount?: number;
  seededRows?: number;
  message: string;
}

function getEnvSqlTarget() {
  return {
    host: process.env.MARIADB_HOST || '',
    port: Number(process.env.MARIADB_PORT || 3306),
    database: process.env.MARIADB_DATABASE || '',
    user: process.env.MARIADB_USER || '',
  };
}

async function seedInitialRecordsInMariaDb(pool: Pool): Promise<number> {
  const [[spCntRow]] = await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM stockpiles');
  const [[flCntRow]] = await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM fleet_units');
  const [[wkCntRow]] = await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM workers');

  if (
    toNum(spCntRow?.cnt, 0) > 0 ||
    toNum(flCntRow?.cnt, 0) > 0 ||
    toNum(wkCntRow?.cnt, 0) > 0
  ) {
    return 0;
  }

  const seed = createInitialSeedData();
  const conn = await pool.getConnection();
  let inserted = 0;

  try {
    await conn.beginTransaction();

    const spMap = new Map<number, number>();
    for (const sp of seed.stockpiles) {
      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO stockpiles (code, material_name, granulometry, zone_location, current_tons, density_t_m3, current_m3, max_capacity_tons, min_alert_tons, unit_price_eur, unit_cost_eur)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sp.code,
          sp.material_name,
          sp.granulometry,
          sp.zone_location,
          sp.current_tons,
          sp.density_t_m3,
          sp.current_m3,
          sp.max_capacity_tons,
          sp.min_alert_tons,
          sp.unit_price_eur,
          sp.unit_cost_eur,
        ],
      );
      spMap.set(sp.id, res.insertId);
      inserted++;
    }

    for (const mv of seed.stockMovements) {
      const targetSpId = spMap.get(mv.stockpile_id);
      if (!targetSpId) continue;
      await conn.execute(
        `INSERT INTO stock_movements (stockpile_id, movement_type, tons, reference_doc, destination_or_source, movement_date, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          targetSpId,
          mv.movement_type,
          mv.tons,
          mv.reference_doc,
          mv.destination_or_source,
          mv.movement_date,
          mv.notes,
        ],
      );
      inserted++;
    }

    for (const pl of seed.productionLogs) {
      const targetSpId = spMap.get(pl.stockpile_id);
      if (!targetSpId) continue;
      await conn.execute(
        `INSERT INTO production_logs (batch_code, production_date, shift, stockpile_id, primary_machine, tons_produced, operating_hours, energy_cost_eur, blasting_cost_eur, wear_parts_cost_eur, labor_cost_eur, maintenance_alloc_eur, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          pl.batch_code,
          pl.production_date,
          pl.shift,
          targetSpId,
          pl.primary_machine,
          pl.tons_produced,
          pl.operating_hours,
          pl.energy_cost_eur,
          pl.blasting_cost_eur,
          pl.wear_parts_cost_eur,
          pl.labor_cost_eur,
          pl.maintenance_alloc_eur,
          pl.notes,
        ],
      );
      inserted++;
    }

    const unitMap = new Map<number, number>();
    for (const u of seed.fleetUnits) {
      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO fleet_units (internal_code, category, brand_model, license_plate, vin_chassis, year, assigned_driver, quarry_zone, status, current_km, current_hours, fuel_type, acquisition_date, image_url, daily_notes, contract_provider, contract_start_date, contract_end_date, contract_rate_eur, contract_billing_unit, includes_driver, includes_fuel, includes_repairs, contract_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          u.internal_code,
          u.category,
          u.brand_model,
          u.license_plate,
          u.vin_chassis,
          u.year,
          u.assigned_driver,
          u.quarry_zone,
          u.status,
          u.current_km,
          u.current_hours,
          u.fuel_type,
          u.acquisition_date,
          u.image_url ?? '',
          u.daily_notes ?? '',
          u.contract_provider ?? null,
          u.contract_start_date ?? null,
          u.contract_end_date ?? null,
          u.contract_rate_eur ?? 0,
          u.contract_billing_unit ?? 'mes',
          u.includes_driver ? 1 : 0,
          u.includes_fuel ? 1 : 0,
          u.includes_repairs ? 1 : 0,
          u.contract_notes ?? '',
        ],
      );
      unitMap.set(u.id, res.insertId);
      inserted++;
    }

    for (const mt of seed.maintenanceTasks) {
      const targetUnitId = unitMap.get(mt.unit_id);
      if (!targetUnitId) continue;
      await conn.execute(
        `INSERT INTO maintenance_tasks (unit_id, task_type, title, description, status, priority, scheduled_date, completed_date, odometer_km, engine_hours, parts_cost_eur, labor_cost_eur, workshop_provider)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          targetUnitId,
          mt.task_type,
          mt.title,
          mt.description,
          mt.status,
          mt.priority,
          mt.scheduled_date,
          mt.completed_date,
          mt.odometer_km,
          mt.engine_hours,
          mt.parts_cost_eur,
          mt.labor_cost_eur,
          mt.workshop_provider,
        ],
      );
      inserted++;
    }

    for (const dl of seed.complianceDeadlines) {
      const targetUnitId = unitMap.get(dl.unit_id);
      if (!targetUnitId) continue;
      await conn.execute(
        `INSERT INTO compliance_deadlines (unit_id, deadline_type, reference_number, issuer, due_date, alert_days_before, annual_cost_eur, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          targetUnitId,
          dl.deadline_type,
          dl.reference_number,
          dl.issuer,
          dl.due_date,
          dl.alert_days_before,
          dl.annual_cost_eur,
          dl.status,
          dl.notes,
        ],
      );
      inserted++;
    }

    for (const fl of seed.fuelMileageLogs) {
      const targetUnitId = unitMap.get(fl.unit_id);
      if (!targetUnitId) continue;
      await conn.execute(
        `INSERT INTO fuel_mileage_logs (unit_id, log_date, odometer_km, km_traveled, engine_hours, hours_worked, fuel_liters, fuel_price_eur_l, total_fuel_cost_eur, other_expense_eur, driver_name, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          targetUnitId,
          fl.log_date,
          fl.odometer_km,
          fl.km_traveled,
          fl.engine_hours,
          fl.hours_worked,
          fl.fuel_liters,
          fl.fuel_price_eur_l,
          fl.total_fuel_cost_eur,
          fl.other_expense_eur,
          fl.driver_name,
          fl.notes,
        ],
      );
      inserted++;
    }

    const workerMap = new Map<number, number>();
    for (const w of seed.workers) {
      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO workers (employee_code, full_name, role_type, work_center, scheduled_shift, daily_contract_hours, photo_url, active, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          w.employee_code,
          w.full_name,
          w.role_type,
          w.work_center,
          w.scheduled_shift,
          w.daily_contract_hours,
          w.photo_url ?? '',
          w.active ? 1 : 0,
          w.status ?? (w.active ? 'activo' : 'baja'),
        ],
      );
      workerMap.set(w.id, res.insertId);
      inserted++;
    }

    for (const al of seed.attendanceLogs) {
      const targetWorkerId = workerMap.get(al.worker_id);
      if (!targetWorkerId) continue;
      const mappedUnits = (al.used_unit_ids ?? [])
        .map((uid) => unitMap.get(uid) ?? uid)
        .filter((uid) => Number.isFinite(uid) && uid > 0);
      await conn.execute(
        `INSERT INTO attendance_logs (worker_id, work_date, work_center, role_performed, labor, work_zone, used_equipment, used_unit_ids, shift_label, clock_in, clock_out, break_minutes, worked_hours, overtime_hours, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          targetWorkerId,
          al.work_date,
          al.work_center,
          al.role_performed,
          al.labor ?? '',
          al.work_zone ?? '',
          al.used_equipment ?? '',
          mappedUnits.join(','),
          al.shift_label,
          al.clock_in,
          al.clock_out,
          al.break_minutes,
          al.worked_hours,
          al.overtime_hours,
          al.status,
          al.notes,
        ],
      );
      inserted++;
    }

    await conn.commit();
    return inserted;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function ensureMariaDbSchema(options?: {
  force?: boolean;
  seedIfEmpty?: boolean;
}): Promise<{ createdCount: number; seededRows: number }> {
  if (!isMariaDbConfigured()) {
    return { createdCount: 0, seededRows: 0 };
  }

  const dbName = sanitizeSqlIdentifier(process.env.MARIADB_DATABASE || '');
  const bootstrapConn = await mysql.createConnection({
    host: process.env.MARIADB_HOST,
    port: Number(process.env.MARIADB_PORT || 3306),
    user: process.env.MARIADB_USER,
    password: process.env.MARIADB_PASSWORD || '',
  });
  try {
    await bootstrapConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await bootstrapConn.end();
  }

  const pool = getPool();
  const [existingRows] = await pool.execute<RowDataPacket[]>(
    'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ?',
    [dbName],
  );
  const existingSet = new Set(existingRows.map((r) => String(r.TABLE_NAME).toLowerCase()));

  let createdCount = 0;
  for (const tbl of MARIADB_TABLES) {
    if (!existingSet.has(tbl.name.toLowerCase()) || options?.force) {
      await pool.query(tbl.ddl);
      if (!existingSet.has(tbl.name.toLowerCase())) {
        createdCount++;
      }
    }
  }

  const initialSettings: ErpSettings = {
    ...DEFAULT_ERP_SETTINGS,
    app_config: {
      ...DEFAULT_ERP_SETTINGS.app_config,
      sql: {
        ...DEFAULT_ERP_SETTINGS.app_config.sql,
        host: process.env.MARIADB_HOST || DEFAULT_ERP_SETTINGS.app_config.sql.host,
        port: Number(process.env.MARIADB_PORT || DEFAULT_ERP_SETTINGS.app_config.sql.port),
        database: dbName,
        user: process.env.MARIADB_USER || DEFAULT_ERP_SETTINGS.app_config.sql.user,
      },
    },
  };

  await pool.execute(
    `INSERT IGNORE INTO erp_settings (id, settings_json) VALUES (1, ?)`,
    [JSON.stringify(initialSettings)],
  );

  await ensureDefaultAdminMariaDb(pool);

  let seededRows = 0;
  if (options?.seedIfEmpty) {
    seededRows = await seedInitialRecordsInMariaDb(pool);
  }

  return { createdCount, seededRows };
}

export async function ensureMariaDbSchemaOnce(): Promise<void> {
  if (!isMariaDbConfigured()) return;
  if (!global._mariaDbSchemaPromise) {
    global._mariaDbSchemaPromise = ensureMariaDbSchema({ force: false, seedIfEmpty: false })
      .then(() => undefined)
      .catch((err) => {
        global._mariaDbSchemaPromise = undefined;
        throw err;
      });
  }
  return global._mariaDbSchemaPromise;
}

export async function getMariaDbTablesStatus(): Promise<MariaDbSchemaStatusResult> {
  const target = getEnvSqlTarget();
  if (!isMariaDbConfigured()) {
    return {
      ok: false,
      storageEngine: 'local-preview',
      sqlEnvConfigured: false,
      target,
      tables: MARIADB_TABLES.map((t) => ({
        name: t.name,
        label: t.label,
        description: t.description,
        exists: false,
        rows: 0,
      })),
      message:
        'Modo vista previa local activo (MARIADB_HOST, MARIADB_USER y MARIADB_DATABASE no definidos en el entorno).',
    };
  }

  const dbName = sanitizeSqlIdentifier(process.env.MARIADB_DATABASE || '');
  try {
    const pool = getPool();
    const [existingRows] = await pool.execute<RowDataPacket[]>(
      'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ?',
      [dbName],
    );
    const existingSet = new Set(existingRows.map((r) => String(r.TABLE_NAME).toLowerCase()));

    const tables: MariaDbTableStatusItem[] = [];
    for (const tbl of MARIADB_TABLES) {
      const exists = existingSet.has(tbl.name.toLowerCase());
      let rows = 0;
      if (exists) {
        const safeTableName = sanitizeSqlIdentifier(tbl.name);
        const [cntRows] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM \`${safeTableName}\``,
        );
        rows = toNum(cntRows[0]?.cnt, 0);
      }
      tables.push({
        name: tbl.name,
        label: tbl.label,
        description: tbl.description,
        exists,
        rows,
      });
    }

    const createdTotal = tables.filter((t) => t.exists).length;
    return {
      ok: true,
      storageEngine: 'mariadb',
      sqlEnvConfigured: true,
      target,
      tables,
      message:
        createdTotal === tables.length
          ? `Todas las ${tables.length} tablas están creadas y sincronizadas en ${dbName}.`
          : `${createdTotal} de ${tables.length} tablas existen en ${dbName}.`,
    };
  } catch (error) {
    console.error('Error inspecting MariaDB tables:', error);
    return {
      ok: false,
      storageEngine: 'mariadb',
      sqlEnvConfigured: true,
      target,
      tables: MARIADB_TABLES.map((t) => ({
        name: t.name,
        label: t.label,
        description: t.description,
        exists: false,
        rows: 0,
      })),
      message: 'No se pudo consultar el estado de las tablas en el servidor MariaDB configurado.',
    };
  }
}

export async function syncMariaDbWorkspace(): Promise<MariaDbSchemaStatusResult> {
  if (!isMariaDbConfigured()) {
    return getMariaDbTablesStatus();
  }
  const { createdCount, seededRows } = await ensureMariaDbSchema({
    force: false,
    seedIfEmpty: false,
  });
  const currentSettings = await getErpSettings();
  await updateErpSettings(currentSettings);
  global._mariaDbSchemaPromise = Promise.resolve();
  const status = await getMariaDbTablesStatus();
  return {
    ...status,
    createdCount,
    seededRows,
    message: `Sincronización completada con ${status.target.database} en ${status.target.host}.`,
  };
}

// ============================================================================
// Existing ERP Domain Mutations (Stockpiles, Production, Fleet, Attendance)
// ============================================================================

export async function createStockpile(
  input: Omit<Stockpile, 'id' | 'updated_at'>,
): Promise<Stockpile> {
  const density = input.density_t_m3 > 0 ? Math.round(input.density_t_m3 * 1000) / 1000 : 1.6;
  const currentM3 =
    Number.isFinite(input.current_m3) && input.current_m3 >= 0
      ? Math.round(input.current_m3 * 100) / 100
      : computeStockpileM3(input.current_tons, density);
  const currentTons = Math.round(currentM3 * density * 100) / 100;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const record: Stockpile = {
      ...input,
      current_tons: currentTons,
      density_t_m3: density,
      current_m3: currentM3,
      id: nextId(store.stockpiles),
      updated_at: new Date().toISOString(),
    };
    store.stockpiles.push(record);
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO stockpiles (code, material_name, granulometry, zone_location, current_tons, density_t_m3, current_m3, max_capacity_tons, min_alert_tons, unit_price_eur, unit_cost_eur)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.code,
      input.material_name,
      input.granulometry,
      input.zone_location,
      currentTons,
      density,
      currentM3,
      input.max_capacity_tons,
      input.min_alert_tons,
      input.unit_price_eur,
      input.unit_cost_eur,
    ],
  );
  return {
    ...input,
    current_tons: currentTons,
    density_t_m3: density,
    current_m3: currentM3,
    id: res.insertId,
    updated_at: new Date().toISOString(),
  };
}

export async function createStockMovement(
  input: Omit<StockMovement, 'id' | 'created_at'> & { volume_m3?: number },
): Promise<StockMovement> {
  const hasVolumeM3 =
    typeof input.volume_m3 === 'number' &&
    Number.isFinite(input.volume_m3) &&
    input.volume_m3 > 0;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const idx = store.stockpiles.findIndex((s) => s.id === input.stockpile_id);
    if (idx === -1) throw new Error('Acopio no encontrado');
    const sp = store.stockpiles[idx];
    const density = sp.density_t_m3 > 0 ? sp.density_t_m3 : 1.6;
    const curM3 =
      Number.isFinite(sp.current_m3) && sp.current_m3 >= 0
        ? sp.current_m3
        : computeStockpileM3(sp.current_tons, density);

    let movementTons: number;
    if (hasVolumeM3) {
      const m3Val = Math.round((input.volume_m3 as number) * 100) / 100;
      movementTons = Math.round(m3Val * density * 100) / 100;
      const nextM3 =
        input.movement_type === 'entrada'
          ? curM3 + m3Val
          : input.movement_type === 'salida'
            ? Math.max(0, curM3 - m3Val)
            : Math.max(0, m3Val);
      sp.current_m3 = Math.round(nextM3 * 100) / 100;
      sp.current_tons = Math.round(sp.current_m3 * density * 100) / 100;
    } else {
      movementTons = Math.round(input.tons * 100) / 100;
      const delta =
        input.movement_type === 'entrada'
          ? movementTons
          : input.movement_type === 'salida'
            ? -movementTons
            : movementTons - sp.current_tons;
      sp.current_tons = Math.max(0, Math.round((sp.current_tons + delta) * 100) / 100);
      sp.current_m3 = computeStockpileM3(sp.current_tons, density);
    }
    sp.updated_at = new Date().toISOString();

    const record: StockMovement = {
      stockpile_id: input.stockpile_id,
      movement_type: input.movement_type,
      tons: movementTons,
      reference_doc: input.reference_doc,
      destination_or_source: input.destination_or_source,
      movement_date: input.movement_date,
      notes: input.notes,
      id: nextId(store.stockMovements),
      created_at: new Date().toISOString(),
    };
    store.stockMovements.unshift(record);
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [spRows] = await conn.execute<RowDataPacket[]>(
      'SELECT current_tons, density_t_m3, current_m3 FROM stockpiles WHERE id = ? FOR UPDATE',
      [input.stockpile_id],
    );
    if (spRows.length === 0) throw new Error('Acopio no encontrado');
    const density = toNum(spRows[0].density_t_m3, 1.6) || 1.6;
    const curTons = toNum(spRows[0].current_tons);
    const curM3 =
      spRows[0].current_m3 !== null && spRows[0].current_m3 !== undefined
        ? toNum(spRows[0].current_m3)
        : computeStockpileM3(curTons, density);

    let movementTons: number;
    let nextM3: number;
    let nextTons: number;
    if (hasVolumeM3) {
      const m3Val = Math.round((input.volume_m3 as number) * 100) / 100;
      movementTons = Math.round(m3Val * density * 100) / 100;
      nextM3 =
        input.movement_type === 'entrada'
          ? curM3 + m3Val
          : input.movement_type === 'salida'
            ? Math.max(0, curM3 - m3Val)
            : Math.max(0, m3Val);
      nextM3 = Math.round(nextM3 * 100) / 100;
      nextTons = Math.round(nextM3 * density * 100) / 100;
    } else {
      movementTons = Math.round(input.tons * 100) / 100;
      nextTons =
        input.movement_type === 'entrada'
          ? curTons + movementTons
          : input.movement_type === 'salida'
            ? Math.max(0, curTons - movementTons)
            : Math.max(0, movementTons);
      nextTons = Math.round(nextTons * 100) / 100;
      nextM3 = computeStockpileM3(nextTons, density);
    }

    const [res] = await conn.execute<ResultSetHeader>(
      `INSERT INTO stock_movements (stockpile_id, movement_type, tons, reference_doc, destination_or_source, movement_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.stockpile_id,
        input.movement_type,
        movementTons,
        input.reference_doc,
        input.destination_or_source,
        input.movement_date,
        input.notes,
      ],
    );

    await conn.execute(
      'UPDATE stockpiles SET current_tons = ?, current_m3 = ? WHERE id = ?',
      [nextTons, nextM3, input.stockpile_id],
    );

    await conn.commit();
    return {
      stockpile_id: input.stockpile_id,
      movement_type: input.movement_type,
      tons: movementTons,
      reference_doc: input.reference_doc,
      destination_or_source: input.destination_or_source,
      movement_date: input.movement_date,
      notes: input.notes,
      id: res.insertId,
      created_at: new Date().toISOString(),
    };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function createProductionLog(
  input: Omit<ProductionLog, 'id' | 'created_at'>,
): Promise<ProductionLog> {
  const totalCost =
    input.energy_cost_eur +
    input.blasting_cost_eur +
    input.wear_parts_cost_eur +
    input.labor_cost_eur +
    input.maintenance_alloc_eur;
  const unitCost =
    input.tons_produced > 0 ? Math.round((totalCost / input.tons_produced) * 100) / 100 : 0;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const sp = store.stockpiles.find((s) => s.id === input.stockpile_id);
    if (sp) {
      sp.current_tons = Math.round((sp.current_tons + input.tons_produced) * 100) / 100;
      sp.current_m3 = computeStockpileM3(sp.current_tons, sp.density_t_m3 || 1.6);
      if (unitCost > 0) sp.unit_cost_eur = unitCost;
      sp.updated_at = new Date().toISOString();
    }
    const record: ProductionLog = {
      ...input,
      id: nextId(store.productionLogs),
      created_at: new Date().toISOString(),
    };
    store.productionLogs.unshift(record);
    store.stockMovements.unshift({
      id: nextId(store.stockMovements),
      stockpile_id: input.stockpile_id,
      movement_type: 'entrada',
      tons: input.tons_produced,
      reference_doc: input.batch_code,
      destination_or_source: input.primary_machine,
      movement_date: input.production_date,
      notes: `Parte turno ${input.shift}`,
      created_at: new Date().toISOString(),
    });
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [res] = await conn.execute<ResultSetHeader>(
      `INSERT INTO production_logs (batch_code, production_date, shift, stockpile_id, primary_machine, tons_produced, operating_hours, energy_cost_eur, blasting_cost_eur, wear_parts_cost_eur, labor_cost_eur, maintenance_alloc_eur, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.batch_code,
        input.production_date,
        input.shift,
        input.stockpile_id,
        input.primary_machine,
        input.tons_produced,
        input.operating_hours,
        input.energy_cost_eur,
        input.blasting_cost_eur,
        input.wear_parts_cost_eur,
        input.labor_cost_eur,
        input.maintenance_alloc_eur,
        input.notes,
      ],
    );
    await conn.execute(
      `UPDATE stockpiles
       SET current_tons = current_tons + ?,
           current_m3 = ROUND((current_tons + ?) / NULLIF(density_t_m3, 0), 2),
           unit_cost_eur = CASE WHEN ? > 0 THEN ? ELSE unit_cost_eur END
       WHERE id = ?`,
      [input.tons_produced, input.tons_produced, unitCost, unitCost, input.stockpile_id],
    );
    await conn.execute(
      `INSERT INTO stock_movements (stockpile_id, movement_type, tons, reference_doc, destination_or_source, movement_date, notes)
       VALUES (?, 'entrada', ?, ?, ?, ?, ?)`,
      [
        input.stockpile_id,
        input.tons_produced,
        input.batch_code,
        input.primary_machine,
        input.production_date,
        `Parte turno ${input.shift}`,
      ],
    );
    await conn.commit();
    return { ...input, id: res.insertId, created_at: new Date().toISOString() };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function createFleetUnit(
  input: Omit<FleetUnit, 'id' | 'updated_at'>,
): Promise<FleetUnit> {
  const normalizedInput: Omit<FleetUnit, 'id' | 'updated_at'> =
    input.category === 'alquiler'
      ? { ...input, includes_driver: false, includes_fuel: false }
      : input;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const record: FleetUnit = {
      ...normalizedInput,
      id: nextId(store.fleetUnits),
      updated_at: new Date().toISOString(),
    };
    store.fleetUnits.push(record);
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO fleet_units (
      internal_code, category, brand_model, license_plate, vin_chassis, year,
      assigned_driver, quarry_zone, status, current_km, current_hours, fuel_type,
      acquisition_date, image_url, daily_notes,
      contract_provider, contract_start_date, contract_end_date, contract_rate_eur,
      contract_billing_unit, includes_driver, includes_fuel, includes_repairs, contract_notes
    )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      normalizedInput.internal_code,
      normalizedInput.category,
      normalizedInput.brand_model,
      normalizedInput.license_plate,
      normalizedInput.vin_chassis,
      normalizedInput.year,
      normalizedInput.assigned_driver,
      normalizedInput.quarry_zone,
      normalizedInput.status,
      normalizedInput.current_km,
      normalizedInput.current_hours,
      normalizedInput.fuel_type,
      normalizedInput.acquisition_date,
      normalizedInput.image_url,
      normalizedInput.daily_notes,
      normalizedInput.contract_provider || null,
      normalizedInput.contract_start_date || null,
      normalizedInput.contract_end_date || null,
      normalizedInput.contract_rate_eur ?? 0,
      normalizedInput.contract_billing_unit || 'mes',
      normalizedInput.includes_driver ? 1 : 0,
      normalizedInput.includes_fuel ? 1 : 0,
      normalizedInput.includes_repairs ? 1 : 0,
      normalizedInput.contract_notes || null,
    ],
  );
  return { ...normalizedInput, id: res.insertId, updated_at: new Date().toISOString() };
}

export async function updateFleetUnit(
  id: number,
  patch: Partial<Omit<FleetUnit, 'id' | 'updated_at'>>,
): Promise<FleetUnit> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const idx = store.fleetUnits.findIndex((u) => u.id === id);
    if (idx === -1) throw new Error('Unidad de flota no encontrada');
    const nextCategory = patch.category ?? store.fleetUnits[idx].category;
    const updated: FleetUnit = {
      ...store.fleetUnits[idx],
      ...patch,
      ...(nextCategory === 'alquiler'
        ? { includes_driver: false, includes_fuel: false }
        : {}),
      updated_at: new Date().toISOString(),
    };
    store.fleetUnits[idx] = updated;
    await writeLocalStore(store);
    return updated;
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM fleet_units WHERE id = ?', [id]);
  if (rows.length === 0) throw new Error('Unidad de flota no encontrada');
  const current = rows[0];
  const merged = {
    internal_code: patch.internal_code ?? String(current.internal_code),
    category: patch.category ?? current.category,
    brand_model: patch.brand_model ?? String(current.brand_model),
    license_plate: patch.license_plate ?? String(current.license_plate),
    vin_chassis: patch.vin_chassis ?? String(current.vin_chassis),
    year: patch.year ?? toNum(current.year),
    assigned_driver: patch.assigned_driver ?? String(current.assigned_driver),
    quarry_zone: patch.quarry_zone ?? String(current.quarry_zone),
    status: patch.status ?? current.status,
    current_km: patch.current_km ?? toNum(current.current_km),
    current_hours: patch.current_hours ?? toNum(current.current_hours),
    fuel_type: patch.fuel_type ?? current.fuel_type,
    acquisition_date: patch.acquisition_date ?? String(current.acquisition_date),
    image_url: patch.image_url ?? String(current.image_url || ''),
    daily_notes: patch.daily_notes ?? String(current.daily_notes || ''),
    contract_provider:
      patch.contract_provider !== undefined
        ? patch.contract_provider
        : current.contract_provider
          ? String(current.contract_provider)
          : '',
    contract_start_date:
      patch.contract_start_date !== undefined
        ? patch.contract_start_date
        : current.contract_start_date
          ? String(current.contract_start_date).slice(0, 10)
          : '',
    contract_end_date:
      patch.contract_end_date !== undefined
        ? patch.contract_end_date
        : current.contract_end_date
          ? String(current.contract_end_date).slice(0, 10)
          : '',
    contract_rate_eur:
      patch.contract_rate_eur !== undefined
        ? patch.contract_rate_eur
        : toNum(current.contract_rate_eur),
    contract_billing_unit:
      patch.contract_billing_unit !== undefined
        ? patch.contract_billing_unit
        : (current.contract_billing_unit || 'mes'),
    includes_driver:
      (patch.category ?? current.category) === 'alquiler'
        ? false
        : patch.includes_driver !== undefined
          ? patch.includes_driver
          : Boolean(current.includes_driver),
    includes_fuel:
      (patch.category ?? current.category) === 'alquiler'
        ? false
        : patch.includes_fuel !== undefined
          ? patch.includes_fuel
          : Boolean(current.includes_fuel),
    includes_repairs:
      patch.includes_repairs !== undefined
        ? patch.includes_repairs
        : Boolean(current.includes_repairs),
    contract_notes:
      patch.contract_notes !== undefined
        ? patch.contract_notes
        : current.contract_notes
          ? String(current.contract_notes)
          : '',
  };

  await pool.execute(
    `UPDATE fleet_units
     SET internal_code=?, category=?, brand_model=?, license_plate=?, vin_chassis=?, year=?,
         assigned_driver=?, quarry_zone=?, status=?, current_km=?, current_hours=?, fuel_type=?,
         acquisition_date=?, image_url=?, daily_notes=?,
         contract_provider=?, contract_start_date=?, contract_end_date=?, contract_rate_eur=?,
         contract_billing_unit=?, includes_driver=?, includes_fuel=?, includes_repairs=?, contract_notes=?
     WHERE id=?`,
    [
      merged.internal_code,
      merged.category,
      merged.brand_model,
      merged.license_plate,
      merged.vin_chassis,
      merged.year,
      merged.assigned_driver,
      merged.quarry_zone,
      merged.status,
      merged.current_km,
      merged.current_hours,
      merged.fuel_type,
      merged.acquisition_date,
      merged.image_url,
      merged.daily_notes,
      merged.contract_provider || null,
      merged.contract_start_date || null,
      merged.contract_end_date || null,
      merged.contract_rate_eur ?? 0,
      merged.contract_billing_unit || 'mes',
      merged.includes_driver ? 1 : 0,
      merged.includes_fuel ? 1 : 0,
      merged.includes_repairs ? 1 : 0,
      merged.contract_notes || null,
      id,
    ],
  );
  return { id, ...merged, updated_at: new Date().toISOString() } as FleetUnit;
}

export async function createMaintenanceTask(
  input: Omit<MaintenanceTask, 'id' | 'created_at'>,
): Promise<MaintenanceTask> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const record: MaintenanceTask = {
      ...input,
      id: nextId(store.maintenanceTasks),
      created_at: new Date().toISOString(),
    };
    store.maintenanceTasks.unshift(record);
    const unit = store.fleetUnits.find((u) => u.id === input.unit_id);
    if (unit && input.status !== 'completado') {
      unit.status = input.task_type === 'averia' ? 'averia' : 'mantenimiento';
      unit.updated_at = new Date().toISOString();
    }
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO maintenance_tasks (unit_id, task_type, title, description, status, priority, scheduled_date, completed_date, odometer_km, engine_hours, parts_cost_eur, labor_cost_eur, workshop_provider)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.unit_id,
      input.task_type,
      input.title,
      input.description,
      input.status,
      input.priority,
      input.scheduled_date,
      input.completed_date,
      input.odometer_km,
      input.engine_hours,
      input.parts_cost_eur,
      input.labor_cost_eur,
      input.workshop_provider,
    ],
  );
  return { ...input, id: res.insertId, created_at: new Date().toISOString() };
}

export async function updateMaintenanceStatus(
  id: number,
  status: MaintenanceTask['status'],
): Promise<MaintenanceTask> {
  const completedDate = status === 'completado' ? new Date().toISOString().slice(0, 10) : null;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const task = store.maintenanceTasks.find((t) => t.id === id);
    if (!task) throw new Error('Tarea de mantenimiento no encontrada');
    task.status = status;
    task.completed_date = completedDate;
    if (status === 'completado') {
      const unit = store.fleetUnits.find((u) => u.id === task.unit_id);
      const hasOtherOpen = store.maintenanceTasks.some(
        (t) => t.unit_id === task.unit_id && t.id !== id && t.status !== 'completado',
      );
      if (unit && !hasOtherOpen && unit.status !== 'baja') {
        unit.status = 'operativo';
        unit.updated_at = new Date().toISOString();
      }
    }
    await writeLocalStore(store);
    return task;
  }

  const pool = getPool();
  await pool.execute(
    'UPDATE maintenance_tasks SET status = ?, completed_date = ? WHERE id = ?',
    [status, completedDate, id],
  );
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM maintenance_tasks WHERE id = ?',
    [id],
  );
  if (rows.length === 0) throw new Error('Tarea de mantenimiento no encontrada');
  const r = rows[0];
  return {
    id: toNum(r.id),
    unit_id: toNum(r.unit_id),
    task_type: r.task_type,
    title: String(r.title),
    description: String(r.description),
    status: r.status,
    priority: r.priority,
    scheduled_date: String(r.scheduled_date),
    completed_date: r.completed_date ? String(r.completed_date) : null,
    odometer_km: toNum(r.odometer_km),
    engine_hours: toNum(r.engine_hours),
    parts_cost_eur: toNum(r.parts_cost_eur),
    labor_cost_eur: toNum(r.labor_cost_eur),
    workshop_provider: String(r.workshop_provider),
    created_at: String(r.created_at || ''),
  };
}

export async function createComplianceDeadline(
  input: Omit<ComplianceDeadline, 'id'>,
): Promise<ComplianceDeadline> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const record: ComplianceDeadline = {
      ...input,
      id: nextId(store.complianceDeadlines),
    };
    store.complianceDeadlines.push(record);
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO compliance_deadlines (unit_id, deadline_type, reference_number, issuer, due_date, alert_days_before, annual_cost_eur, status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.unit_id,
      input.deadline_type,
      input.reference_number,
      input.issuer,
      input.due_date,
      input.alert_days_before,
      input.annual_cost_eur,
      input.status,
      input.notes,
    ],
  );
  return { ...input, id: res.insertId };
}

export async function renewComplianceDeadline(
  id: number,
  newDueDate: string,
): Promise<ComplianceDeadline> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const item = store.complianceDeadlines.find((d) => d.id === id);
    if (!item) throw new Error('Plazo no encontrado');
    item.due_date = newDueDate;
    item.status = 'vigente';
    await writeLocalStore(store);
    return item;
  }

  const pool = getPool();
  await pool.execute(
    'UPDATE compliance_deadlines SET due_date = ?, status = ? WHERE id = ?',
    [newDueDate, 'vigente', id],
  );
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM compliance_deadlines WHERE id = ?',
    [id],
  );
  if (rows.length === 0) throw new Error('Plazo no encontrado');
  const r = rows[0];
  return {
    id: toNum(r.id),
    unit_id: toNum(r.unit_id),
    deadline_type: r.deadline_type,
    reference_number: String(r.reference_number),
    issuer: String(r.issuer),
    due_date: String(r.due_date),
    alert_days_before: toNum(r.alert_days_before, 30),
    annual_cost_eur: toNum(r.annual_cost_eur),
    status: r.status,
    notes: String(r.notes || ''),
  };
}

export async function createFuelMileageLog(
  input: Omit<FuelMileageLog, 'id'>,
): Promise<FuelMileageLog> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const record: FuelMileageLog = {
      ...input,
      id: nextId(store.fuelMileageLogs),
    };
    store.fuelMileageLogs.unshift(record);
    const unit = store.fleetUnits.find((u) => u.id === input.unit_id);
    if (unit) {
      if (input.odometer_km > unit.current_km) unit.current_km = input.odometer_km;
      if (input.engine_hours > unit.current_hours) unit.current_hours = input.engine_hours;
      unit.updated_at = new Date().toISOString();
    }
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [res] = await conn.execute<ResultSetHeader>(
      `INSERT INTO fuel_mileage_logs (unit_id, log_date, odometer_km, km_traveled, engine_hours, hours_worked, fuel_liters, fuel_price_eur_l, total_fuel_cost_eur, other_expense_eur, driver_name, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.unit_id,
        input.log_date,
        input.odometer_km,
        input.km_traveled,
        input.engine_hours,
        input.hours_worked,
        input.fuel_liters,
        input.fuel_price_eur_l,
        input.total_fuel_cost_eur,
        input.other_expense_eur,
        input.driver_name,
        input.notes,
      ],
    );
    await conn.execute(
      `UPDATE fleet_units
       SET current_km = GREATEST(current_km, ?), current_hours = GREATEST(current_hours, ?)
       WHERE id = ?`,
      [input.odometer_km, input.engine_hours, input.unit_id],
    );
    await conn.commit();
    return { ...input, id: res.insertId };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function createWorker(
  input: Omit<Worker, 'id' | 'has_pin'> & { pin?: string },
): Promise<Worker> {
  const pinHash = input.pin && input.pin.trim().length >= 4 ? hashSecret(input.pin.trim()) : null;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    if (
      store.workers.some(
        (w) => w.employee_code.toUpperCase() === input.employee_code.toUpperCase(),
      )
    ) {
      throw new Error('Ya existe un trabajador con ese código de empleado.');
    }
    const id = nextId(store.workers);
    const { pin: _pinIgnored, ...workerFields } = input;
    void _pinIgnored;
    const statusVal = workerFields.status || (workerFields.active !== false ? 'activo' : 'baja');
    const record: Worker = {
      ...workerFields,
      status: statusVal,
      active: workerFields.active !== false && statusVal === 'activo',
      id,
      has_pin: Boolean(pinHash),
    };
    store.workers.push(record);
    if (pinHash) {
      store._workerPinHashes = { ...(store._workerPinHashes ?? {}), [id]: pinHash };
    }
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const statusVal = input.status || (input.active !== false ? 'activo' : 'baja');
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO workers (employee_code, full_name, role_type, work_center, scheduled_shift, daily_contract_hours, pin_hash, photo_url, active, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.employee_code,
      input.full_name,
      input.role_type,
      input.work_center,
      input.scheduled_shift,
      input.daily_contract_hours,
      pinHash,
      input.photo_url || '',
      input.active !== false && statusVal === 'activo' ? 1 : 0,
      statusVal,
    ],
  );
  const { pin: _pinIgnored, ...workerFields } = input;
  void _pinIgnored;
  return {
    ...workerFields,
    photo_url: input.photo_url || '',
    status: statusVal,
    active: input.active !== false && statusVal === 'activo',
    id: res.insertId,
    has_pin: Boolean(pinHash),
  };
}

export async function updateWorker(
  id: number,
  patch: Partial<Omit<Worker, 'id' | 'has_pin'>> & {
    new_pin?: string;
    clear_pin?: boolean;
  },
): Promise<Worker> {
  const cleanCode =
    patch.employee_code !== undefined ? patch.employee_code.trim().toUpperCase() : undefined;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const worker = store.workers.find((w) => w.id === id);
    if (!worker) throw new Error('Trabajador no encontrado.');
    if (cleanCode) {
      const duplicate = store.workers.some(
        (w) => w.id !== id && w.employee_code.toUpperCase() === cleanCode,
      );
      if (duplicate) throw new Error('Ya existe otro trabajador con ese código de empleado.');
      worker.employee_code = cleanCode;
    }
    if (patch.full_name !== undefined) worker.full_name = patch.full_name;
    if (patch.role_type !== undefined) worker.role_type = patch.role_type;
    if (patch.work_center !== undefined) worker.work_center = patch.work_center;
    if (patch.scheduled_shift !== undefined) worker.scheduled_shift = patch.scheduled_shift;
    if (patch.daily_contract_hours !== undefined) {
      worker.daily_contract_hours = patch.daily_contract_hours;
    }
    if (patch.photo_url !== undefined) worker.photo_url = patch.photo_url;
    if (patch.active !== undefined) worker.active = patch.active;
    if (patch.status !== undefined) {
      worker.status = patch.status;
      worker.active = patch.status === 'activo';
    } else if (patch.active !== undefined) {
      worker.status = patch.active ? 'activo' : 'baja';
    } else if (!worker.status) {
      worker.status = worker.active ? 'activo' : 'baja';
    }

    const hashes = { ...(store._workerPinHashes ?? {}) };
    if (patch.clear_pin) {
      delete hashes[id];
    } else if (patch.new_pin && patch.new_pin.trim().length >= 4) {
      hashes[id] = hashSecret(patch.new_pin.trim());
    }
    store._workerPinHashes = hashes;
    await writeLocalStore(store);
    return { ...worker, has_pin: Boolean(hashes[id]) };
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM workers WHERE id = ?', [id]);
  if (rows.length === 0) throw new Error('Trabajador no encontrado.');
  const cur = rows[0];
  const nextCode = cleanCode || String(cur.employee_code);
  if (nextCode !== String(cur.employee_code).toUpperCase()) {
    const [dupRows] = await pool.execute<RowDataPacket[]>(
      'SELECT id FROM workers WHERE UPPER(employee_code) = ? AND id <> ? LIMIT 1',
      [nextCode, id],
    );
    if (dupRows.length > 0) {
      throw new Error('Ya existe otro trabajador con ese código de empleado.');
    }
  }
  const statusVal =
    patch.status !== undefined
      ? patch.status
      : patch.active !== undefined
        ? (patch.active ? 'activo' : 'baja')
        : String(cur.status || (Boolean(cur.active) ? 'activo' : 'baja'));

  const merged = {
    employee_code: nextCode,
    full_name: patch.full_name ?? String(cur.full_name),
    role_type: patch.role_type ?? (cur.role_type as Worker['role_type']),
    work_center: patch.work_center ?? String(cur.work_center),
    scheduled_shift: patch.scheduled_shift ?? String(cur.scheduled_shift),
    daily_contract_hours:
      patch.daily_contract_hours ?? toNum(cur.daily_contract_hours, 8),
    photo_url:
      patch.photo_url !== undefined
        ? patch.photo_url
        : cur.photo_url
          ? String(cur.photo_url)
          : '',
    status: statusVal as Worker['status'],
    active: statusVal === 'activo',
  };

  let nextPinHash = cur.pin_hash ? String(cur.pin_hash) : null;
  if (patch.clear_pin) {
    nextPinHash = null;
  } else if (patch.new_pin && patch.new_pin.trim().length >= 4) {
    nextPinHash = hashSecret(patch.new_pin.trim());
  }

  await pool.execute(
    `UPDATE workers
     SET employee_code = ?, full_name = ?, role_type = ?, work_center = ?, scheduled_shift = ?, daily_contract_hours = ?, photo_url = ?, active = ?, status = ?, pin_hash = ?
     WHERE id = ?`,
    [
      merged.employee_code,
      merged.full_name,
      merged.role_type,
      merged.work_center,
      merged.scheduled_shift,
      merged.daily_contract_hours,
      merged.photo_url,
      merged.active ? 1 : 0,
      merged.status,
      nextPinHash,
      id,
    ],
  );
  return {
    id,
    ...merged,
    has_pin: Boolean(nextPinHash),
  };
}

export async function createAttendanceLog(
  input: Omit<AttendanceLog, 'id' | 'worked_hours' | 'overtime_hours'> & {
    manual_worked_hours?: number | null;
  },
): Promise<AttendanceLog> {
  const { manual_worked_hours, ...cleanInput } = input;
  const serializedUnitIds = cleanInput.used_unit_ids.join(',');

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const worker = store.workers.find((w) => w.id === cleanInput.worker_id);
    if (!worker) throw new Error('Trabajador no encontrado');
    const calc =
      cleanInput.status === 'ausencia'
        ? { workedHours: 0, overtimeHours: 0 }
        : manual_worked_hours && manual_worked_hours > 0
          ? {
              workedHours: Math.round(manual_worked_hours * 100) / 100,
              overtimeHours: Math.max(
                0,
                Math.round((manual_worked_hours - worker.daily_contract_hours) * 100) / 100,
              ),
            }
          : computeWorkedHours(
              cleanInput.clock_in,
              cleanInput.clock_out,
              cleanInput.break_minutes,
              worker.daily_contract_hours,
            );
    const record: AttendanceLog = {
      ...cleanInput,
      labor: cleanInput.labor ?? '',
      id: nextId(store.attendanceLogs),
      worked_hours: calc.workedHours,
      overtime_hours: calc.overtimeHours,
    };
    store.attendanceLogs.unshift(record);
    recomputeSameDayOvertimeLocal(
      store,
      cleanInput.worker_id,
      cleanInput.work_date,
      worker.daily_contract_hours,
    );
    await writeLocalStore(store);
    return record;
  }

  const pool = getPool();
  const [wRows] = await pool.execute<RowDataPacket[]>(
    'SELECT daily_contract_hours FROM workers WHERE id = ?',
    [cleanInput.worker_id],
  );
  if (wRows.length === 0) throw new Error('Trabajador no encontrado');
  const contractHours = toNum(wRows[0].daily_contract_hours, 8);
  const calc =
    cleanInput.status === 'ausencia'
      ? { workedHours: 0, overtimeHours: 0 }
      : manual_worked_hours && manual_worked_hours > 0
        ? {
            workedHours: Math.round(manual_worked_hours * 100) / 100,
            overtimeHours: Math.max(
              0,
              Math.round((manual_worked_hours - contractHours) * 100) / 100,
            ),
          }
        : computeWorkedHours(
            cleanInput.clock_in,
            cleanInput.clock_out,
            cleanInput.break_minutes,
            contractHours,
          );

  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO attendance_logs (worker_id, work_date, work_center, role_performed, labor, work_zone, used_equipment, used_unit_ids, shift_label, clock_in, clock_out, break_minutes, worked_hours, overtime_hours, status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      cleanInput.worker_id,
      cleanInput.work_date,
      cleanInput.work_center,
      cleanInput.role_performed,
      cleanInput.labor ?? '',
      cleanInput.work_zone,
      cleanInput.used_equipment,
      serializedUnitIds,
      cleanInput.shift_label,
      cleanInput.clock_in,
      cleanInput.clock_out,
      cleanInput.break_minutes,
      calc.workedHours,
      calc.overtimeHours,
      cleanInput.status,
      cleanInput.notes,
    ],
  );
  const overtimeMap = await recomputeSameDayOvertimeMariaDb(
    pool,
    cleanInput.worker_id,
    cleanInput.work_date,
    contractHours,
  );
  return {
    ...cleanInput,
    id: res.insertId,
    worked_hours: calc.workedHours,
    overtime_hours: overtimeMap.get(res.insertId) ?? calc.overtimeHours,
  };
}

export async function clockOutAttendanceLog(
  id: number,
  clockOut: string,
  breakMinutes: number,
  notes?: string,
  usedEquipment?: string,
  usedUnitIds?: number[],
  ownerWorkerId?: number,
): Promise<AttendanceLog> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const log = store.attendanceLogs.find((l) => l.id === id);
    if (!log) throw new Error('Registro de fichaje no encontrado');
    if (ownerWorkerId !== undefined && log.worker_id !== ownerWorkerId) {
      throw new Error('No autorizado para cerrar este fichaje');
    }
    const worker = store.workers.find((w) => w.id === log.worker_id);
    const contractHours = worker?.daily_contract_hours ?? 8;
    const { workedHours, overtimeHours } = computeWorkedHours(
      log.clock_in,
      clockOut,
      breakMinutes,
      contractHours,
    );
    log.clock_out = clockOut;
    log.break_minutes = breakMinutes;
    log.worked_hours = workedHours;
    log.overtime_hours = overtimeHours;
    log.status = 'completado';
    if (notes !== undefined && notes.trim()) log.notes = notes.trim();
    if (usedEquipment !== undefined && usedEquipment.trim()) {
      log.used_equipment = usedEquipment.trim();
    }
    if (usedUnitIds !== undefined) log.used_unit_ids = usedUnitIds;
    recomputeSameDayOvertimeLocal(store, log.worker_id, log.work_date, contractHours);
    await writeLocalStore(store);
    return log;
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT a.*, w.daily_contract_hours
     FROM attendance_logs a
     INNER JOIN workers w ON w.id = a.worker_id
     WHERE a.id = ?`,
    [id],
  );
  if (rows.length === 0) throw new Error('Registro de fichaje no encontrado');
  const row = rows[0];
  if (ownerWorkerId !== undefined && toNum(row.worker_id) !== ownerWorkerId) {
    throw new Error('No autorizado para cerrar este fichaje');
  }
  const clockIn = String(row.clock_in);
  const contractHours = toNum(row.daily_contract_hours, 8);
  const { workedHours, overtimeHours } = computeWorkedHours(
    clockIn,
    clockOut,
    breakMinutes,
    contractHours,
  );
  const finalNotes = notes && notes.trim() ? notes.trim() : String(row.notes || '');
  const finalEquip =
    usedEquipment && usedEquipment.trim()
      ? usedEquipment.trim()
      : String(row.used_equipment || '');
  const finalUnitIds = usedUnitIds
    ? usedUnitIds
    : String(row.used_unit_ids || '')
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n > 0);

  await pool.execute(
    `UPDATE attendance_logs
     SET clock_out = ?, break_minutes = ?, worked_hours = ?, overtime_hours = ?, status = 'completado', notes = ?, used_equipment = ?, used_unit_ids = ?
     WHERE id = ?`,
    [
      clockOut,
      breakMinutes,
      workedHours,
      overtimeHours,
      finalNotes,
      finalEquip,
      finalUnitIds.join(','),
      id,
    ],
  );

  const workerId = toNum(row.worker_id);
  const workDate = String(row.work_date);
  const overtimeMap = await recomputeSameDayOvertimeMariaDb(
    pool,
    workerId,
    workDate,
    contractHours,
  );

  return {
    id,
    worker_id: workerId,
    work_date: workDate,
    work_center: String(row.work_center),
    role_performed: (row.role_performed || 'planta') as AttendanceLog['role_performed'],
    work_zone: String(row.work_zone || ''),
    used_equipment: finalEquip,
    used_unit_ids: finalUnitIds,
    shift_label: String(row.shift_label),
    clock_in: clockIn,
    clock_out: clockOut,
    break_minutes: breakMinutes,
    worked_hours: workedHours,
    overtime_hours: overtimeMap.get(id) ?? overtimeHours,
    status: 'completado',
    notes: finalNotes,
  };
}

// ============================================================================
// Full Admin Parameter Editing & Deletion for Operational Entities
// ============================================================================

export async function updateStockpile(
  id: number,
  patch: Partial<Omit<Stockpile, 'id' | 'updated_at'>>,
): Promise<Stockpile> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const idx = store.stockpiles.findIndex((s) => s.id === id);
    if (idx === -1) throw new Error('Acopio no encontrado.');
    const cur = store.stockpiles[idx];
    const curDensity = cur.density_t_m3 > 0 ? cur.density_t_m3 : 1.6;
    const curM3 =
      Number.isFinite(cur.current_m3) && cur.current_m3 >= 0
        ? cur.current_m3
        : computeStockpileM3(cur.current_tons, curDensity);
    const nextDensity =
      patch.density_t_m3 !== undefined && patch.density_t_m3 > 0
        ? Math.round(patch.density_t_m3 * 1000) / 1000
        : curDensity;

    // m³ is the default primary input; tons are calculated as m³ × density
    let nextM3: number;
    let nextTons: number;
    if (patch.current_m3 !== undefined) {
      nextM3 = Math.round(Math.max(0, patch.current_m3) * 100) / 100;
      nextTons = Math.round(nextM3 * nextDensity * 100) / 100;
    } else if (patch.current_tons !== undefined) {
      nextTons = Math.round(Math.max(0, patch.current_tons) * 100) / 100;
      nextM3 = computeStockpileM3(nextTons, nextDensity);
    } else {
      nextM3 = curM3;
      nextTons = Math.round(nextM3 * nextDensity * 100) / 100;
    }

    const updated: Stockpile = {
      ...cur,
      ...patch,
      current_tons: nextTons,
      density_t_m3: nextDensity,
      current_m3: nextM3,
      updated_at: new Date().toISOString(),
    };
    store.stockpiles[idx] = updated;
    await writeLocalStore(store);
    return updated;
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM stockpiles WHERE id = ?', [id]);
  if (rows.length === 0) throw new Error('Acopio no encontrado.');
  const cur = rows[0];
  const curTons = toNum(cur.current_tons);
  const curDensity = toNum(cur.density_t_m3, 1.6) || 1.6;
  const curM3 =
    cur.current_m3 !== null && cur.current_m3 !== undefined
      ? toNum(cur.current_m3)
      : computeStockpileM3(curTons, curDensity);
  const nextDensity =
    patch.density_t_m3 !== undefined && patch.density_t_m3 > 0
      ? Math.round(patch.density_t_m3 * 1000) / 1000
      : curDensity;

  let nextM3: number;
  let nextTons: number;
  if (patch.current_m3 !== undefined) {
    nextM3 = Math.round(Math.max(0, patch.current_m3) * 100) / 100;
    nextTons = Math.round(nextM3 * nextDensity * 100) / 100;
  } else if (patch.current_tons !== undefined) {
    nextTons = Math.round(Math.max(0, patch.current_tons) * 100) / 100;
    nextM3 = computeStockpileM3(nextTons, nextDensity);
  } else {
    nextM3 = curM3;
    nextTons = Math.round(nextM3 * nextDensity * 100) / 100;
  }

  const merged = {
    code: patch.code ?? String(cur.code),
    material_name: patch.material_name ?? String(cur.material_name),
    granulometry: patch.granulometry ?? String(cur.granulometry),
    zone_location: patch.zone_location ?? String(cur.zone_location),
    current_tons: nextTons,
    density_t_m3: nextDensity,
    current_m3: nextM3,
    max_capacity_tons: patch.max_capacity_tons ?? toNum(cur.max_capacity_tons),
    min_alert_tons: patch.min_alert_tons ?? toNum(cur.min_alert_tons),
    unit_price_eur: patch.unit_price_eur ?? toNum(cur.unit_price_eur),
    unit_cost_eur: patch.unit_cost_eur ?? toNum(cur.unit_cost_eur),
  };

  await pool.execute(
    `UPDATE stockpiles
     SET code = ?, material_name = ?, granulometry = ?, zone_location = ?, current_tons = ?, density_t_m3 = ?, current_m3 = ?, max_capacity_tons = ?, min_alert_tons = ?, unit_price_eur = ?, unit_cost_eur = ?
     WHERE id = ?`,
    [
      merged.code,
      merged.material_name,
      merged.granulometry,
      merged.zone_location,
      merged.current_tons,
      merged.density_t_m3,
      merged.current_m3,
      merged.max_capacity_tons,
      merged.min_alert_tons,
      merged.unit_price_eur,
      merged.unit_cost_eur,
      id,
    ],
  );
  return { id, ...merged, updated_at: new Date().toISOString() };
}

export async function deleteStockpile(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.stockpiles = store.stockpiles.filter((s) => s.id !== id);
    await writeLocalStore(store);
    return;
  }
  const pool = getPool();
  await pool.execute('DELETE FROM stockpiles WHERE id = ?', [id]);
}

export async function updateProductionLog(
  id: number,
  patch: Partial<Omit<ProductionLog, 'id' | 'created_at'>>,
): Promise<ProductionLog> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const idx = store.productionLogs.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Parte de producción no encontrado.');
    const prev = store.productionLogs[idx];
    const updated: ProductionLog = { ...prev, ...patch };
    store.productionLogs[idx] = updated;

    // Adjust stockpile tonnage & m3 delta when tons or target stockpile changes
    if (prev.stockpile_id === updated.stockpile_id) {
      const delta = updated.tons_produced - prev.tons_produced;
      if (delta !== 0) {
        const sp = store.stockpiles.find((s) => s.id === updated.stockpile_id);
        if (sp) {
          sp.current_tons = Math.max(0, Math.round((sp.current_tons + delta) * 100) / 100);
          sp.current_m3 = computeStockpileM3(sp.current_tons, sp.density_t_m3 || 1.6);
          sp.updated_at = new Date().toISOString();
        }
      }
    } else {
      const prevSp = store.stockpiles.find((s) => s.id === prev.stockpile_id);
      const nextSp = store.stockpiles.find((s) => s.id === updated.stockpile_id);
      if (prevSp) {
        prevSp.current_tons = Math.max(
          0,
          Math.round((prevSp.current_tons - prev.tons_produced) * 100) / 100,
        );
        prevSp.current_m3 = computeStockpileM3(prevSp.current_tons, prevSp.density_t_m3 || 1.6);
        prevSp.updated_at = new Date().toISOString();
      }
      if (nextSp) {
        nextSp.current_tons = Math.round((nextSp.current_tons + updated.tons_produced) * 100) / 100;
        nextSp.current_m3 = computeStockpileM3(nextSp.current_tons, nextSp.density_t_m3 || 1.6);
        nextSp.updated_at = new Date().toISOString();
      }
    }

    await writeLocalStore(store);
    return updated;
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM production_logs WHERE id = ?',
    [id],
  );
  if (rows.length === 0) throw new Error('Parte de producción no encontrado.');
  const cur = rows[0];
  const merged = {
    batch_code: patch.batch_code ?? String(cur.batch_code),
    production_date: patch.production_date ?? String(cur.production_date),
    shift: (patch.shift ?? cur.shift) as ProductionLog['shift'],
    stockpile_id: patch.stockpile_id ?? toNum(cur.stockpile_id),
    primary_machine: patch.primary_machine ?? String(cur.primary_machine),
    tons_produced: patch.tons_produced ?? toNum(cur.tons_produced),
    operating_hours: patch.operating_hours ?? toNum(cur.operating_hours),
    energy_cost_eur: patch.energy_cost_eur ?? toNum(cur.energy_cost_eur),
    blasting_cost_eur: patch.blasting_cost_eur ?? toNum(cur.blasting_cost_eur),
    wear_parts_cost_eur: patch.wear_parts_cost_eur ?? toNum(cur.wear_parts_cost_eur),
    labor_cost_eur: patch.labor_cost_eur ?? toNum(cur.labor_cost_eur),
    maintenance_alloc_eur: patch.maintenance_alloc_eur ?? toNum(cur.maintenance_alloc_eur),
    notes: patch.notes ?? String(cur.notes || ''),
  };

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `UPDATE production_logs
       SET batch_code = ?, production_date = ?, shift = ?, stockpile_id = ?, primary_machine = ?, tons_produced = ?, operating_hours = ?, energy_cost_eur = ?, blasting_cost_eur = ?, wear_parts_cost_eur = ?, labor_cost_eur = ?, maintenance_alloc_eur = ?, notes = ?
       WHERE id = ?`,
      [
        merged.batch_code,
        merged.production_date,
        merged.shift,
        merged.stockpile_id,
        merged.primary_machine,
        merged.tons_produced,
        merged.operating_hours,
        merged.energy_cost_eur,
        merged.blasting_cost_eur,
        merged.wear_parts_cost_eur,
        merged.labor_cost_eur,
        merged.maintenance_alloc_eur,
        merged.notes,
        id,
      ],
    );
    const prevStockpileId = toNum(cur.stockpile_id);
    const prevTons = toNum(cur.tons_produced);
    if (prevStockpileId === merged.stockpile_id) {
      const delta = merged.tons_produced - prevTons;
      if (delta !== 0) {
        await conn.execute(
          'UPDATE stockpiles SET current_tons = GREATEST(0, current_tons + ?), current_m3 = ROUND(GREATEST(0, current_tons + ?) / NULLIF(density_t_m3, 0), 2) WHERE id = ?',
          [delta, delta, merged.stockpile_id],
        );
      }
    } else {
      await conn.execute(
        'UPDATE stockpiles SET current_tons = GREATEST(0, current_tons - ?), current_m3 = ROUND(GREATEST(0, current_tons - ?) / NULLIF(density_t_m3, 0), 2) WHERE id = ?',
        [prevTons, prevTons, prevStockpileId],
      );
      await conn.execute(
        'UPDATE stockpiles SET current_tons = current_tons + ?, current_m3 = ROUND((current_tons + ?) / NULLIF(density_t_m3, 0), 2) WHERE id = ?',
        [merged.tons_produced, merged.tons_produced, merged.stockpile_id],
      );
    }
    await conn.commit();
    return { id, ...merged, created_at: String(cur.created_at || '') };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function deleteProductionLog(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.productionLogs = store.productionLogs.filter((p) => p.id !== id);
    await writeLocalStore(store);
    return;
  }
  const pool = getPool();
  await pool.execute('DELETE FROM production_logs WHERE id = ?', [id]);
}

export async function deleteWorker(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.workers = store.workers.filter((w) => w.id !== id);
    store.attendanceLogs = store.attendanceLogs.filter((l) => l.worker_id !== id);
    const pins = { ...(store._workerPinHashes ?? {}) };
    delete pins[id];
    store._workerPinHashes = pins;
    await writeLocalStore(store);
    return;
  }
  const pool = getPool();
  await pool.execute('DELETE FROM workers WHERE id = ?', [id]);
}

export async function deleteFleetUnit(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.fleetUnits = store.fleetUnits.filter((u) => u.id !== id);
    store.maintenanceTasks = store.maintenanceTasks.filter((t) => t.unit_id !== id);
    store.complianceDeadlines = store.complianceDeadlines.filter((d) => d.unit_id !== id);
    store.fuelMileageLogs = store.fuelMileageLogs.filter((f) => f.unit_id !== id);
    await writeLocalStore(store);
    return;
  }
  const pool = getPool();
  await pool.execute('DELETE FROM fleet_units WHERE id = ?', [id]);
}

export async function updateMaintenanceTask(
  id: number,
  patch: Partial<Omit<MaintenanceTask, 'id' | 'created_at'>>,
): Promise<MaintenanceTask> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const idx = store.maintenanceTasks.findIndex((t) => t.id === id);
    if (idx === -1) throw new Error('Tarea de mantenimiento no encontrada.');
    const updated: MaintenanceTask = { ...store.maintenanceTasks[idx], ...patch };
    store.maintenanceTasks[idx] = updated;
    await writeLocalStore(store);
    return updated;
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM maintenance_tasks WHERE id = ?',
    [id],
  );
  if (rows.length === 0) throw new Error('Tarea de mantenimiento no encontrada.');
  const cur = rows[0];
  const merged = {
    unit_id: patch.unit_id ?? toNum(cur.unit_id),
    task_type: (patch.task_type ?? cur.task_type) as MaintenanceTask['task_type'],
    title: patch.title ?? String(cur.title),
    description: patch.description ?? String(cur.description),
    status: (patch.status ?? cur.status) as MaintenanceTask['status'],
    priority: (patch.priority ?? cur.priority) as MaintenanceTask['priority'],
    scheduled_date: patch.scheduled_date ?? String(cur.scheduled_date),
    completed_date:
      patch.completed_date !== undefined
        ? patch.completed_date
        : cur.completed_date
          ? String(cur.completed_date)
          : null,
    odometer_km: patch.odometer_km ?? toNum(cur.odometer_km),
    engine_hours: patch.engine_hours ?? toNum(cur.engine_hours),
    parts_cost_eur: patch.parts_cost_eur ?? toNum(cur.parts_cost_eur),
    labor_cost_eur: patch.labor_cost_eur ?? toNum(cur.labor_cost_eur),
    workshop_provider: patch.workshop_provider ?? String(cur.workshop_provider),
  };

  await pool.execute(
    `UPDATE maintenance_tasks
     SET unit_id = ?, task_type = ?, title = ?, description = ?, status = ?, priority = ?, scheduled_date = ?, completed_date = ?, odometer_km = ?, engine_hours = ?, parts_cost_eur = ?, labor_cost_eur = ?, workshop_provider = ?
     WHERE id = ?`,
    [
      merged.unit_id,
      merged.task_type,
      merged.title,
      merged.description,
      merged.status,
      merged.priority,
      merged.scheduled_date,
      merged.completed_date,
      merged.odometer_km,
      merged.engine_hours,
      merged.parts_cost_eur,
      merged.labor_cost_eur,
      merged.workshop_provider,
      id,
    ],
  );
  return { id, ...merged, created_at: String(cur.created_at || '') };
}

export async function deleteMaintenanceTask(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.maintenanceTasks = store.maintenanceTasks.filter((t) => t.id !== id);
    await writeLocalStore(store);
    return;
  }
  const pool = getPool();
  await pool.execute('DELETE FROM maintenance_tasks WHERE id = ?', [id]);
}

export async function updateComplianceDeadline(
  id: number,
  patch: Partial<Omit<ComplianceDeadline, 'id'>>,
): Promise<ComplianceDeadline> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const idx = store.complianceDeadlines.findIndex((d) => d.id === id);
    if (idx === -1) throw new Error('Plazo no encontrado.');
    const updated: ComplianceDeadline = { ...store.complianceDeadlines[idx], ...patch };
    store.complianceDeadlines[idx] = updated;
    await writeLocalStore(store);
    return updated;
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM compliance_deadlines WHERE id = ?',
    [id],
  );
  if (rows.length === 0) throw new Error('Plazo no encontrado.');
  const cur = rows[0];
  const merged = {
    unit_id: patch.unit_id ?? toNum(cur.unit_id),
    deadline_type: (patch.deadline_type ?? cur.deadline_type) as ComplianceDeadline['deadline_type'],
    reference_number: patch.reference_number ?? String(cur.reference_number),
    issuer: patch.issuer ?? String(cur.issuer),
    due_date: patch.due_date ?? String(cur.due_date),
    alert_days_before: patch.alert_days_before ?? toNum(cur.alert_days_before, 30),
    annual_cost_eur: patch.annual_cost_eur ?? toNum(cur.annual_cost_eur),
    status: (patch.status ?? cur.status) as ComplianceDeadline['status'],
    notes: patch.notes ?? String(cur.notes || ''),
  };

  await pool.execute(
    `UPDATE compliance_deadlines
     SET unit_id = ?, deadline_type = ?, reference_number = ?, issuer = ?, due_date = ?, alert_days_before = ?, annual_cost_eur = ?, status = ?, notes = ?
     WHERE id = ?`,
    [
      merged.unit_id,
      merged.deadline_type,
      merged.reference_number,
      merged.issuer,
      merged.due_date,
      merged.alert_days_before,
      merged.annual_cost_eur,
      merged.status,
      merged.notes,
      id,
    ],
  );
  return { id, ...merged };
}

export async function deleteComplianceDeadline(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.complianceDeadlines = store.complianceDeadlines.filter((d) => d.id !== id);
    await writeLocalStore(store);
    return;
  }
  const pool = getPool();
  await pool.execute('DELETE FROM compliance_deadlines WHERE id = ?', [id]);
}

export async function updateFuelMileageLog(
  id: number,
  patch: Partial<Omit<FuelMileageLog, 'id'>>,
): Promise<FuelMileageLog> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const idx = store.fuelMileageLogs.findIndex((f) => f.id === id);
    if (idx === -1) throw new Error('Registro de repostaje no encontrado.');
    const merged: FuelMileageLog = { ...store.fuelMileageLogs[idx], ...patch };
    merged.total_fuel_cost_eur =
      Math.round(merged.fuel_liters * merged.fuel_price_eur_l * 100) / 100;
    store.fuelMileageLogs[idx] = merged;
    await writeLocalStore(store);
    return merged;
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM fuel_mileage_logs WHERE id = ?',
    [id],
  );
  if (rows.length === 0) throw new Error('Registro de repostaje no encontrado.');
  const cur = rows[0];
  const fuel_liters = patch.fuel_liters ?? toNum(cur.fuel_liters);
  const fuel_price_eur_l = patch.fuel_price_eur_l ?? toNum(cur.fuel_price_eur_l);
  const merged = {
    unit_id: patch.unit_id ?? toNum(cur.unit_id),
    log_date: patch.log_date ?? String(cur.log_date),
    odometer_km: patch.odometer_km ?? toNum(cur.odometer_km),
    km_traveled: patch.km_traveled ?? toNum(cur.km_traveled),
    engine_hours: patch.engine_hours ?? toNum(cur.engine_hours),
    hours_worked: patch.hours_worked ?? toNum(cur.hours_worked),
    fuel_liters,
    fuel_price_eur_l,
    total_fuel_cost_eur: Math.round(fuel_liters * fuel_price_eur_l * 100) / 100,
    other_expense_eur: patch.other_expense_eur ?? toNum(cur.other_expense_eur),
    driver_name: patch.driver_name ?? String(cur.driver_name),
    notes: patch.notes ?? String(cur.notes || ''),
  };

  await pool.execute(
    `UPDATE fuel_mileage_logs
     SET unit_id = ?, log_date = ?, odometer_km = ?, km_traveled = ?, engine_hours = ?, hours_worked = ?, fuel_liters = ?, fuel_price_eur_l = ?, total_fuel_cost_eur = ?, other_expense_eur = ?, driver_name = ?, notes = ?
     WHERE id = ?`,
    [
      merged.unit_id,
      merged.log_date,
      merged.odometer_km,
      merged.km_traveled,
      merged.engine_hours,
      merged.hours_worked,
      merged.fuel_liters,
      merged.fuel_price_eur_l,
      merged.total_fuel_cost_eur,
      merged.other_expense_eur,
      merged.driver_name,
      merged.notes,
      id,
    ],
  );
  return { id, ...merged };
}

export async function deleteFuelMileageLog(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.fuelMileageLogs = store.fuelMileageLogs.filter((f) => f.id !== id);
    await writeLocalStore(store);
    return;
  }
  const pool = getPool();
  await pool.execute('DELETE FROM fuel_mileage_logs WHERE id = ?', [id]);
}

export async function updateAttendanceLog(
  id: number,
  patch: Partial<Omit<AttendanceLog, 'id' | 'worked_hours' | 'overtime_hours'>> & {
    manual_worked_hours?: number | null;
  },
): Promise<AttendanceLog> {
  const { manual_worked_hours, ...cleanPatch } = patch;

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const idx = store.attendanceLogs.findIndex((l) => l.id === id);
    if (idx === -1) throw new Error('Registro de fichaje no encontrado.');
    const prev = store.attendanceLogs[idx];
    const nextWorkerId = cleanPatch.worker_id ?? prev.worker_id;
    const worker = store.workers.find((w) => w.id === nextWorkerId);
    const contractHours = worker?.daily_contract_hours ?? 8;

    const mergedBase = {
      ...prev,
      ...cleanPatch,
    };

    const calc =
      mergedBase.status === 'ausencia'
        ? { workedHours: 0, overtimeHours: 0 }
        : manual_worked_hours !== undefined &&
            manual_worked_hours !== null &&
            manual_worked_hours > 0
          ? {
              workedHours: Math.round(manual_worked_hours * 100) / 100,
              overtimeHours: Math.max(
                0,
                Math.round((manual_worked_hours - contractHours) * 100) / 100,
              ),
            }
          : computeWorkedHours(
              mergedBase.clock_in,
              mergedBase.clock_out,
              mergedBase.break_minutes,
              contractHours,
            );

    const updated: AttendanceLog = {
      ...mergedBase,
      worked_hours: calc.workedHours,
      overtime_hours: calc.overtimeHours,
    };
    store.attendanceLogs[idx] = updated;
    recomputeSameDayOvertimeLocal(store, updated.worker_id, updated.work_date, contractHours);
    if (prev.worker_id !== updated.worker_id || prev.work_date !== updated.work_date) {
      const prevWorker = store.workers.find((w) => w.id === prev.worker_id);
      recomputeSameDayOvertimeLocal(
        store,
        prev.worker_id,
        prev.work_date,
        prevWorker?.daily_contract_hours ?? 8,
      );
    }
    await writeLocalStore(store);
    return store.attendanceLogs[idx];
  }

  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM attendance_logs WHERE id = ?',
    [id],
  );
  if (rows.length === 0) throw new Error('Registro de fichaje no encontrado.');
  const cur = rows[0];
  const prevWorkerId = toNum(cur.worker_id);
  const prevWorkDate = String(cur.work_date);
  const nextWorkerId = cleanPatch.worker_id ?? prevWorkerId;
  const [wRows] = await pool.execute<RowDataPacket[]>(
    'SELECT daily_contract_hours FROM workers WHERE id = ?',
    [nextWorkerId],
  );
  const contractHours = wRows.length > 0 ? toNum(wRows[0].daily_contract_hours, 8) : 8;

  const prevUnitIds = String(cur.used_unit_ids || '')
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);

  const merged = {
    worker_id: nextWorkerId,
    work_date: cleanPatch.work_date ?? prevWorkDate,
    work_center: cleanPatch.work_center ?? String(cur.work_center),
    role_performed: (cleanPatch.role_performed ?? cur.role_performed ?? 'planta') as AttendanceLog['role_performed'],
    labor: cleanPatch.labor ?? String(cur.labor || ''),
    work_zone: cleanPatch.work_zone ?? String(cur.work_zone || ''),
    used_equipment: cleanPatch.used_equipment ?? String(cur.used_equipment || ''),
    used_unit_ids: cleanPatch.used_unit_ids ?? prevUnitIds,
    shift_label: cleanPatch.shift_label ?? String(cur.shift_label),
    clock_in: cleanPatch.clock_in ?? String(cur.clock_in),
    clock_out:
      cleanPatch.clock_out !== undefined
        ? cleanPatch.clock_out
        : cur.clock_out
          ? String(cur.clock_out)
          : null,
    break_minutes: cleanPatch.break_minutes ?? toNum(cur.break_minutes),
    status: (cleanPatch.status ?? cur.status) as AttendanceLog['status'],
    notes: cleanPatch.notes ?? String(cur.notes || ''),
  };

  const calc =
    merged.status === 'ausencia'
      ? { workedHours: 0, overtimeHours: 0 }
      : manual_worked_hours !== undefined &&
          manual_worked_hours !== null &&
          manual_worked_hours > 0
        ? {
            workedHours: Math.round(manual_worked_hours * 100) / 100,
            overtimeHours: Math.max(
              0,
              Math.round((manual_worked_hours - contractHours) * 100) / 100,
            ),
          }
        : computeWorkedHours(
            merged.clock_in,
            merged.clock_out,
            merged.break_minutes,
            contractHours,
          );

  await pool.execute(
    `UPDATE attendance_logs
     SET worker_id = ?, work_date = ?, work_center = ?, role_performed = ?, labor = ?, work_zone = ?, used_equipment = ?, used_unit_ids = ?, shift_label = ?, clock_in = ?, clock_out = ?, break_minutes = ?, worked_hours = ?, overtime_hours = ?, status = ?, notes = ?
     WHERE id = ?`,
    [
      merged.worker_id,
      merged.work_date,
      merged.work_center,
      merged.role_performed,
      merged.labor,
      merged.work_zone,
      merged.used_equipment,
      merged.used_unit_ids.join(','),
      merged.shift_label,
      merged.clock_in,
      merged.clock_out,
      merged.break_minutes,
      calc.workedHours,
      calc.overtimeHours,
      merged.status,
      merged.notes,
      id,
    ],
  );

  const overtimeMap = await recomputeSameDayOvertimeMariaDb(
    pool,
    merged.worker_id,
    merged.work_date,
    contractHours,
  );
  if (prevWorkerId !== merged.worker_id || prevWorkDate !== merged.work_date) {
    const [pwRows] = await pool.execute<RowDataPacket[]>(
      'SELECT daily_contract_hours FROM workers WHERE id = ?',
      [prevWorkerId],
    );
    const prevContract = pwRows.length > 0 ? toNum(pwRows[0].daily_contract_hours, 8) : 8;
    await recomputeSameDayOvertimeMariaDb(pool, prevWorkerId, prevWorkDate, prevContract);
  }

  return {
    id,
    ...merged,
    worked_hours: calc.workedHours,
    overtime_hours: overtimeMap.get(id) ?? calc.overtimeHours,
  };
}

export async function deleteAttendanceLog(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    const removed = store.attendanceLogs.find((l) => l.id === id);
    store.attendanceLogs = store.attendanceLogs.filter((l) => l.id !== id);
    if (removed) {
      const worker = store.workers.find((w) => w.id === removed.worker_id);
      recomputeSameDayOvertimeLocal(
        store,
        removed.worker_id,
        removed.work_date,
        worker?.daily_contract_hours ?? 8,
      );
    }
    await writeLocalStore(store);
    return;
  }
  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT worker_id, work_date FROM attendance_logs WHERE id = ?',
    [id],
  );
  await pool.execute('DELETE FROM attendance_logs WHERE id = ?', [id]);
  if (rows.length > 0) {
    const workerId = toNum(rows[0].worker_id);
    const workDate = String(rows[0].work_date);
    const [wRows] = await pool.execute<RowDataPacket[]>(
      'SELECT daily_contract_hours FROM workers WHERE id = ?',
      [workerId],
    );
    const contractHours = wRows.length > 0 ? toNum(wRows[0].daily_contract_hours, 8) : 8;
    await recomputeSameDayOvertimeMariaDb(pool, workerId, workDate, contractHours);
  }
}

// ============================================================================
// Document Management (Calidad, Ambiental, Permisos, PRL)
// ============================================================================

function normalizeTags(raw: string[] | string | undefined): string[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim()).filter(Boolean).slice(0, 12);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 12);
  }
  return [];
}

export async function createDocument(input: {
  title: string;
  category: DocumentCategory;
  entity_type: DocumentEntityType;
  entity_id?: number | null;
  entity_name: string;
  file_url?: string;
  file_name: string;
  file_size_kb: number;
  issue_date: string;
  expiry_date?: string | null;
  tags?: string[] | string;
  notes: string;
  uploaded_by: string;
}): Promise<DocumentItem> {
  const tags = normalizeTags(input.tags);
  const nowIso = new Date().toISOString();

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    if (!Array.isArray(store.documents)) store.documents = [];
    const created: DocumentItem = {
      id: nextId(store.documents),
      title: input.title,
      category: input.category,
      entity_type: input.entity_type,
      entity_id: input.entity_id && input.entity_id > 0 ? input.entity_id : undefined,
      entity_name: input.entity_name,
      file_url: input.file_url || undefined,
      file_name: input.file_name,
      file_size_kb: input.file_size_kb,
      issue_date: input.issue_date,
      expiry_date: input.expiry_date || null,
      tags,
      notes: input.notes,
      uploaded_by: input.uploaded_by,
      created_at: nowIso,
    };
    store.documents.unshift(created);
    await writeLocalStore(store);
    return created;
  }

  await ensureMariaDbSchemaOnce();
  const pool = getPool();
  const [res] = await pool.execute<ResultSetHeader>(
    `INSERT INTO documents
      (title, category, entity_type, entity_id, entity_name, file_url, file_name, file_size_kb, issue_date, expiry_date, tags, notes, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.title,
      input.category,
      input.entity_type,
      input.entity_id && input.entity_id > 0 ? input.entity_id : null,
      input.entity_name,
      input.file_url || null,
      input.file_name,
      Math.round(input.file_size_kb),
      toSqlDate(input.issue_date),
      input.expiry_date ? toSqlDate(input.expiry_date) : null,
      tags.join(', '),
      input.notes,
      input.uploaded_by,
    ],
  );
  return {
    id: res.insertId,
    title: input.title,
    category: input.category,
    entity_type: input.entity_type,
    entity_id: input.entity_id && input.entity_id > 0 ? input.entity_id : undefined,
    entity_name: input.entity_name,
    file_url: input.file_url || undefined,
    file_name: input.file_name,
    file_size_kb: Math.round(input.file_size_kb),
    issue_date: input.issue_date,
    expiry_date: input.expiry_date || null,
    tags,
    notes: input.notes,
    uploaded_by: input.uploaded_by,
    created_at: nowIso,
  };
}

export async function updateDocument(
  id: number,
  patch: {
    title?: string;
    category?: DocumentCategory;
    entity_type?: DocumentEntityType;
    entity_id?: number | null;
    entity_name?: string;
    file_url?: string | null;
    file_name?: string;
    file_size_kb?: number;
    issue_date?: string;
    expiry_date?: string | null;
    tags?: string[] | string;
    notes?: string;
  },
): Promise<DocumentItem> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    if (!Array.isArray(store.documents)) store.documents = [];
    const idx = store.documents.findIndex((d) => d.id === id);
    if (idx === -1) throw new Error('Documento no encontrado.');
    const prev = store.documents[idx];
    const updated: DocumentItem = {
      ...prev,
      title: patch.title ?? prev.title,
      category: patch.category ?? prev.category,
      entity_type: patch.entity_type ?? prev.entity_type,
      entity_id:
        patch.entity_id !== undefined
          ? patch.entity_id && patch.entity_id > 0
            ? patch.entity_id
            : undefined
          : prev.entity_id,
      entity_name: patch.entity_name ?? prev.entity_name,
      file_url:
        patch.file_url !== undefined ? (patch.file_url || undefined) : prev.file_url,
      file_name: patch.file_name ?? prev.file_name,
      file_size_kb: patch.file_size_kb ?? prev.file_size_kb,
      issue_date: patch.issue_date ?? prev.issue_date,
      expiry_date: patch.expiry_date !== undefined ? patch.expiry_date : prev.expiry_date,
      tags: patch.tags !== undefined ? normalizeTags(patch.tags) : prev.tags,
      notes: patch.notes ?? prev.notes,
    };
    store.documents[idx] = updated;
    await writeLocalStore(store);
    return updated;
  }

  await ensureMariaDbSchemaOnce();
  const pool = getPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM documents WHERE id = ?',
    [id],
  );
  if (rows.length === 0) throw new Error('Documento no encontrado.');
  const cur = rows[0];
  const prevTags = String(cur.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const nextTags = patch.tags !== undefined ? normalizeTags(patch.tags) : prevTags;
  const merged: DocumentItem = {
    id,
    title: patch.title ?? String(cur.title),
    category: (patch.category ?? cur.category ?? 'Calidad') as DocumentCategory,
    entity_type: (patch.entity_type ?? cur.entity_type ?? 'cantera') as DocumentEntityType,
    entity_id:
      patch.entity_id !== undefined
        ? patch.entity_id && patch.entity_id > 0
          ? patch.entity_id
          : undefined
        : cur.entity_id !== undefined && cur.entity_id !== null
          ? toNum(cur.entity_id)
          : undefined,
    entity_name: patch.entity_name ?? String(cur.entity_name || ''),
    file_url:
      patch.file_url !== undefined
        ? patch.file_url || undefined
        : cur.file_url
          ? String(cur.file_url)
          : undefined,
    file_name: patch.file_name ?? String(cur.file_name || 'documento.pdf'),
    file_size_kb: Math.round(patch.file_size_kb ?? toNum(cur.file_size_kb, 0)),
    issue_date: patch.issue_date ?? String(cur.issue_date || ''),
    expiry_date:
      patch.expiry_date !== undefined
        ? patch.expiry_date
        : cur.expiry_date
          ? String(cur.expiry_date)
          : null,
    tags: nextTags,
    notes: patch.notes ?? String(cur.notes || ''),
    uploaded_by: String(cur.uploaded_by || 'Administrador'),
    created_at: String(cur.created_at || ''),
  };

  await pool.execute(
    `UPDATE documents
     SET title = ?, category = ?, entity_type = ?, entity_id = ?, entity_name = ?, file_url = ?, file_name = ?, file_size_kb = ?, issue_date = ?, expiry_date = ?, tags = ?, notes = ?
     WHERE id = ?`,
    [
      merged.title,
      merged.category,
      merged.entity_type,
      merged.entity_id ?? null,
      merged.entity_name,
      merged.file_url ?? null,
      merged.file_name,
      merged.file_size_kb,
      toSqlDate(merged.issue_date),
      merged.expiry_date ? toSqlDate(merged.expiry_date) : null,
      merged.tags.join(', '),
      merged.notes,
      id,
    ],
  );
  return merged;
}

export async function deleteDocument(id: number): Promise<void> {
  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    store.documents = (store.documents ?? []).filter((d) => d.id !== id);
    await writeLocalStore(store);
    return;
  }
  await ensureMariaDbSchemaOnce();
  const pool = getPool();
  await pool.execute('DELETE FROM documents WHERE id = ?', [id]);
}

// ============================================================================
// Full Backup Export & ZIP Restore (Data, Photos, Credentials & Settings)
// ============================================================================

export interface ErpBackupBundle {
  storageEngine: 'mariadb' | 'local-preview';
  exportedAt: string;
  stockpiles: Stockpile[];
  stockMovements: StockMovement[];
  productionLogs: ProductionLog[];
  fleetUnits: FleetUnit[];
  maintenanceTasks: MaintenanceTask[];
  complianceDeadlines: ComplianceDeadline[];
  fuelMileageLogs: FuelMileageLog[];
  workers: Worker[];
  attendanceLogs: AttendanceLog[];
  documents?: DocumentItem[];
  appUsers: AppUser[];
  userPasswordHashes: Record<number, string>;
  workerPinHashes: Record<number, string>;
  settings: ErpSettings;
}

export interface ErpRestoreOptions {
  restoreData: boolean;
  restorePhotos: boolean;
  restoreConfig: boolean;
}

export interface ErpRestoreResult {
  storageEngine: 'mariadb' | 'local-preview';
  restoredData: boolean;
  restoredPhotos: boolean;
  restoredConfig: boolean;
  counts: {
    stockpiles: number;
    stockMovements: number;
    productionLogs: number;
    fleetUnits: number;
    maintenanceTasks: number;
    complianceDeadlines: number;
    fuelMileageLogs: number;
    workers: number;
    attendanceLogs: number;
    appUsers: number;
    photosApplied: number;
  };
}

function toSqlDate(value: string | null | undefined, fallback = '2026-01-01'): string {
  if (!value || typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : fallback;
}

function toSqlDateTime(value: string | null | undefined): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 19);
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export async function exportErpBackupBundle(): Promise<ErpBackupBundle> {
  const exportedAt = new Date().toISOString();

  if (!isMariaDbConfigured()) {
    const store = await readLocalStore();
    return {
      storageEngine: 'local-preview',
      exportedAt,
      stockpiles: store.stockpiles,
      stockMovements: store.stockMovements,
      productionLogs: store.productionLogs,
      fleetUnits: store.fleetUnits,
      maintenanceTasks: store.maintenanceTasks,
      complianceDeadlines: store.complianceDeadlines,
      fuelMileageLogs: store.fuelMileageLogs,
      workers: store.workers.map((w) => ({
        ...w,
        has_pin: Boolean(store._workerPinHashes?.[w.id]),
      })),
      attendanceLogs: store.attendanceLogs,
      documents: store.documents ?? [],
      appUsers: store.appUsers,
      userPasswordHashes: { ...(store._userPasswordHashes ?? {}) },
      workerPinHashes: { ...(store._workerPinHashes ?? {}) },
      settings: mergeSettings(store.settings),
    };
  }

  await ensureMariaDbSchemaOnce();
  const pool = getPool();
  await ensureDefaultAdminMariaDb(pool);

  const [
    [stockpileRows],
    [movementRows],
    [productionRows],
    [fleetRows],
    [maintRows],
    [deadlineRows],
    [fuelRows],
    [workerRows],
    [attendanceRows],
    [userRows],
  ] = await Promise.all([
    pool.execute<RowDataPacket[]>('SELECT * FROM stockpiles ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM stock_movements ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM production_logs ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM fleet_units ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM maintenance_tasks ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM compliance_deadlines ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM fuel_mileage_logs ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM workers ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM attendance_logs ORDER BY id ASC'),
    pool.execute<RowDataPacket[]>('SELECT * FROM app_users ORDER BY id ASC'),
  ]);

  let documentRows: RowDataPacket[] = [];
  try {
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM documents ORDER BY id ASC');
    documentRows = rows;
  } catch {
    documentRows = [];
  }

  const settings = await getErpSettings();
  const userPasswordHashes: Record<number, string> = {};
  const workerPinHashes: Record<number, string> = {};

  const workers: Worker[] = workerRows.map((r) => {
    const id = toNum(r.id);
    const pinHash = String(r.pin_hash || '');
    if (pinHash) workerPinHashes[id] = pinHash;
    return {
      id,
      employee_code: String(r.employee_code),
      full_name: String(r.full_name),
      role_type: r.role_type as Worker['role_type'],
      work_center: String(r.work_center),
      scheduled_shift: String(r.scheduled_shift),
      daily_contract_hours: toNum(r.daily_contract_hours, 8),
      photo_url: r.photo_url ? String(r.photo_url) : '',
      active: Boolean(r.active),
      status: (r.status || (Boolean(r.active) ? 'activo' : 'baja')) as Worker['status'],
      has_pin: Boolean(pinHash),
    };
  });

  const appUsers: AppUser[] = userRows.map((r) => {
    const id = toNum(r.id);
    const pwdHash = String(r.password_hash || '');
    if (pwdHash) userPasswordHashes[id] = pwdHash;
    return {
      id,
      username: String(r.username),
      full_name: String(r.full_name),
      email: String(r.email || ''),
      role: r.role as AppUserRole,
      active: Boolean(r.active),
      last_login_at: r.last_login_at ? String(r.last_login_at) : null,
      created_at: String(r.created_at || ''),
    };
  });

  return {
    storageEngine: 'mariadb',
    exportedAt,
    stockpiles: stockpileRows.map((r) => {
      const currentTons = toNum(r.current_tons);
      const density = toNum(r.density_t_m3, 1.6) || 1.6;
      const rawM3 = r.current_m3 !== undefined && r.current_m3 !== null ? toNum(r.current_m3) : -1;
      return {
        id: toNum(r.id),
        code: String(r.code),
        material_name: String(r.material_name),
        granulometry: String(r.granulometry),
        zone_location: String(r.zone_location),
        current_tons: currentTons,
        density_t_m3: density,
        current_m3: rawM3 >= 0 ? rawM3 : computeStockpileM3(currentTons, density),
        max_capacity_tons: toNum(r.max_capacity_tons),
        min_alert_tons: toNum(r.min_alert_tons),
        unit_price_eur: toNum(r.unit_price_eur),
        unit_cost_eur: toNum(r.unit_cost_eur),
        updated_at: String(r.updated_at || ''),
      };
    }),
    stockMovements: movementRows.map((r) => ({
      id: toNum(r.id),
      stockpile_id: toNum(r.stockpile_id),
      movement_type: r.movement_type as StockMovement['movement_type'],
      tons: toNum(r.tons),
      reference_doc: String(r.reference_doc),
      destination_or_source: String(r.destination_or_source),
      movement_date: String(r.movement_date),
      notes: String(r.notes || ''),
      created_at: String(r.created_at || ''),
    })),
    productionLogs: productionRows.map((r) => ({
      id: toNum(r.id),
      batch_code: String(r.batch_code),
      production_date: String(r.production_date),
      shift: r.shift as ProductionLog['shift'],
      stockpile_id: toNum(r.stockpile_id),
      primary_machine: String(r.primary_machine),
      tons_produced: toNum(r.tons_produced),
      operating_hours: toNum(r.operating_hours),
      energy_cost_eur: toNum(r.energy_cost_eur),
      blasting_cost_eur: toNum(r.blasting_cost_eur),
      wear_parts_cost_eur: toNum(r.wear_parts_cost_eur),
      labor_cost_eur: toNum(r.labor_cost_eur),
      maintenance_alloc_eur: toNum(r.maintenance_alloc_eur),
      notes: String(r.notes || ''),
      created_at: String(r.created_at || ''),
    })),
    fleetUnits: fleetRows.map((r) => ({
      id: toNum(r.id),
      internal_code: String(r.internal_code),
      category: r.category as FleetUnit['category'],
      brand_model: String(r.brand_model),
      license_plate: String(r.license_plate),
      vin_chassis: String(r.vin_chassis),
      year: toNum(r.year),
      assigned_driver: String(r.assigned_driver),
      quarry_zone: String(r.quarry_zone),
      status: r.status as FleetUnit['status'],
      current_km: toNum(r.current_km),
      current_hours: toNum(r.current_hours),
      fuel_type: r.fuel_type as FleetUnit['fuel_type'],
      acquisition_date: String(r.acquisition_date),
      image_url: String(r.image_url || ''),
      daily_notes: String(r.daily_notes || ''),
      contract_provider: r.contract_provider ? String(r.contract_provider) : undefined,
      contract_start_date: r.contract_start_date ? String(r.contract_start_date).slice(0, 10) : undefined,
      contract_end_date: r.contract_end_date ? String(r.contract_end_date).slice(0, 10) : undefined,
      contract_rate_eur:
        r.contract_rate_eur !== undefined && r.contract_rate_eur !== null
          ? toNum(r.contract_rate_eur)
          : undefined,
      contract_billing_unit: r.contract_billing_unit
        ? (r.contract_billing_unit as FleetUnit['contract_billing_unit'])
        : undefined,
      includes_driver:
        r.includes_driver !== undefined && r.includes_driver !== null
          ? Boolean(r.includes_driver)
          : undefined,
      includes_fuel:
        r.includes_fuel !== undefined && r.includes_fuel !== null
          ? Boolean(r.includes_fuel)
          : undefined,
      includes_repairs:
        r.includes_repairs !== undefined && r.includes_repairs !== null
          ? Boolean(r.includes_repairs)
          : undefined,
      contract_notes: r.contract_notes ? String(r.contract_notes) : undefined,
      updated_at: String(r.updated_at || ''),
    })),
    maintenanceTasks: maintRows.map((r) => ({
      id: toNum(r.id),
      unit_id: toNum(r.unit_id),
      task_type: r.task_type as MaintenanceTask['task_type'],
      title: String(r.title),
      description: String(r.description),
      status: r.status as MaintenanceTask['status'],
      priority: r.priority as MaintenanceTask['priority'],
      scheduled_date: String(r.scheduled_date),
      completed_date: r.completed_date ? String(r.completed_date) : null,
      odometer_km: toNum(r.odometer_km),
      engine_hours: toNum(r.engine_hours),
      parts_cost_eur: toNum(r.parts_cost_eur),
      labor_cost_eur: toNum(r.labor_cost_eur),
      workshop_provider: String(r.workshop_provider),
      created_at: String(r.created_at || ''),
    })),
    complianceDeadlines: deadlineRows.map((r) => ({
      id: toNum(r.id),
      unit_id: toNum(r.unit_id),
      deadline_type: r.deadline_type as ComplianceDeadline['deadline_type'],
      reference_number: String(r.reference_number),
      issuer: String(r.issuer),
      due_date: String(r.due_date),
      alert_days_before: toNum(r.alert_days_before, 30),
      annual_cost_eur: toNum(r.annual_cost_eur),
      status: r.status as ComplianceDeadline['status'],
      notes: String(r.notes || ''),
    })),
    fuelMileageLogs: fuelRows.map((r) => ({
      id: toNum(r.id),
      unit_id: toNum(r.unit_id),
      log_date: String(r.log_date),
      odometer_km: toNum(r.odometer_km),
      km_traveled: toNum(r.km_traveled),
      engine_hours: toNum(r.engine_hours),
      hours_worked: toNum(r.hours_worked),
      fuel_liters: toNum(r.fuel_liters),
      fuel_price_eur_l: toNum(r.fuel_price_eur_l),
      total_fuel_cost_eur: toNum(r.total_fuel_cost_eur),
      other_expense_eur: toNum(r.other_expense_eur),
      driver_name: String(r.driver_name),
      notes: String(r.notes || ''),
    })),
    workers,
    attendanceLogs: attendanceRows.map((r) => ({
      id: toNum(r.id),
      worker_id: toNum(r.worker_id),
      work_date: String(r.work_date),
      work_center: String(r.work_center),
      role_performed: (r.role_performed || 'planta') as AttendanceLog['role_performed'],
      labor: String(r.labor || ''),
      work_zone: String(r.work_zone || ''),
      used_equipment: String(r.used_equipment || ''),
      used_unit_ids: String(r.used_unit_ids || '')
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n > 0),
      shift_label: String(r.shift_label),
      clock_in: String(r.clock_in),
      clock_out: r.clock_out ? String(r.clock_out) : null,
      break_minutes: toNum(r.break_minutes),
      worked_hours: toNum(r.worked_hours),
      overtime_hours: toNum(r.overtime_hours),
      status: r.status as AttendanceLog['status'],
      notes: String(r.notes || ''),
    })),
    documents: documentRows.map((r) => ({
      id: toNum(r.id),
      title: String(r.title),
      category: (r.category || 'Calidad') as DocumentCategory,
      entity_type: (r.entity_type || 'cantera') as DocumentEntityType,
      entity_id: r.entity_id !== undefined && r.entity_id !== null ? toNum(r.entity_id) : undefined,
      entity_name: String(r.entity_name || ''),
      file_url: r.file_url ? String(r.file_url) : undefined,
      file_name: String(r.file_name || 'documento.pdf'),
      file_size_kb: toNum(r.file_size_kb, 0),
      issue_date: String(r.issue_date || ''),
      expiry_date: r.expiry_date ? String(r.expiry_date) : null,
      tags: String(r.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      notes: String(r.notes || ''),
      uploaded_by: String(r.uploaded_by || 'Administrador'),
      created_at: String(r.created_at || ''),
    })),
    appUsers,
    userPasswordHashes,
    workerPinHashes,
    settings,
  };
}

export async function restoreErpBackupBundle(
  incoming: Partial<ErpBackupBundle>,
  options: ErpRestoreOptions,
): Promise<ErpRestoreResult> {
  const current = await exportErpBackupBundle();
  let photosApplied = 0;

  // Build final settings combining options.restoreConfig & options.restorePhotos
  const baseSettings = options.restoreConfig && incoming.settings
    ? mergeSettings(incoming.settings)
    : mergeSettings(current.settings);

  let finalSettings = mergeSettings(baseSettings);

  if (options.restorePhotos && incoming.settings) {
    if (incoming.settings.general?.company_logo_url !== undefined) {
      finalSettings.general.company_logo_url = incoming.settings.general.company_logo_url;
      if (incoming.settings.general.company_logo_url) photosApplied++;
    }
    const incomingCenterMaps = incoming.settings.general?.work_center_maps ?? [];
    if (incomingCenterMaps.length > 0) {
      const existingMaps = finalSettings.general.work_center_maps ?? [];
      finalSettings.general.work_center_maps = existingMaps.map((m) => {
        const match = incomingCenterMaps.find((im) => im.work_center === m.work_center);
        if (match?.photo_url) {
          photosApplied++;
          return { ...m, photo_url: match.photo_url };
        }
        return m;
      });
    }
    const incomingStockMaps = incoming.settings.inventory?.stockpile_zone_maps ?? [];
    if (incomingStockMaps.length > 0) {
      const existingStockMaps = finalSettings.inventory.stockpile_zone_maps ?? [];
      finalSettings.inventory.stockpile_zone_maps = existingStockMaps.map((m) => {
        const match = incomingStockMaps.find((im) => im.stockpile_zone === m.stockpile_zone);
        if (match?.photo_url) {
          photosApplied++;
          return { ...m, photo_url: match.photo_url };
        }
        return m;
      });
    }
  } else if (!options.restorePhotos && options.restoreConfig) {
    // Preserve existing photos when restoring config without photos
    finalSettings.general.company_logo_url = current.settings.general.company_logo_url;
    const curCenterMaps = current.settings.general.work_center_maps ?? [];
    finalSettings.general.work_center_maps = (finalSettings.general.work_center_maps ?? []).map((m) => {
      const curMatch = curCenterMaps.find((cm) => cm.work_center === m.work_center);
      return curMatch ? { ...m, photo_url: curMatch.photo_url } : { ...m, photo_url: '' };
    });
    const curStockMaps = current.settings.inventory.stockpile_zone_maps ?? [];
    finalSettings.inventory.stockpile_zone_maps = (finalSettings.inventory.stockpile_zone_maps ?? []).map((m) => {
      const curMatch = curStockMaps.find((cm) => cm.stockpile_zone === m.stockpile_zone);
      return curMatch ? { ...m, photo_url: curMatch.photo_url } : { ...m, photo_url: '' };
    });
  }

  // Merge workers & fleet photos according to options
  const incomingWorkers = Array.isArray(incoming.workers) ? incoming.workers : [];
  const incomingFleet = Array.isArray(incoming.fleetUnits) ? incoming.fleetUnits : [];

  let finalWorkers: Worker[] = current.workers;
  let finalFleet: FleetUnit[] = current.fleetUnits;

  if (options.restoreData) {
    finalWorkers = incomingWorkers.map((w) => {
      if (options.restorePhotos) {
        if (w.photo_url) photosApplied++;
        return { ...w };
      }
      const existing = current.workers.find(
        (cw) => cw.id === w.id || cw.employee_code === w.employee_code,
      );
      return { ...w, photo_url: existing?.photo_url || '' };
    });
    finalFleet = incomingFleet.map((u) => {
      if (options.restorePhotos) {
        if (u.image_url) photosApplied++;
        return { ...u };
      }
      const existing = current.fleetUnits.find(
        (cu) => cu.id === u.id || cu.internal_code === u.internal_code,
      );
      return { ...u, image_url: existing?.image_url || '' };
    });
  } else if (options.restorePhotos) {
    finalWorkers = current.workers.map((cw) => {
      const match = incomingWorkers.find(
        (iw) => iw.id === cw.id || iw.employee_code === cw.employee_code,
      );
      if (match?.photo_url !== undefined) {
        if (match.photo_url) photosApplied++;
        return { ...cw, photo_url: match.photo_url };
      }
      return cw;
    });
    finalFleet = current.fleetUnits.map((cu) => {
      const match = incomingFleet.find(
        (iu) => iu.id === cu.id || iu.internal_code === cu.internal_code,
      );
      if (match?.image_url !== undefined) {
        if (match.image_url) photosApplied++;
        return { ...cu, image_url: match.image_url };
      }
      return cu;
    });
  }

  const finalStockpiles = options.restoreData && Array.isArray(incoming.stockpiles)
    ? incoming.stockpiles
    : current.stockpiles;
  const stockpileIds = new Set(finalStockpiles.map((s) => s.id));

  const finalMovements = options.restoreData && Array.isArray(incoming.stockMovements)
    ? incoming.stockMovements.filter((m) => stockpileIds.has(m.stockpile_id))
    : current.stockMovements;

  const finalProduction = options.restoreData && Array.isArray(incoming.productionLogs)
    ? incoming.productionLogs.filter((p) => stockpileIds.has(p.stockpile_id))
    : current.productionLogs;

  const fleetIds = new Set(finalFleet.map((u) => u.id));

  const finalMaint = options.restoreData && Array.isArray(incoming.maintenanceTasks)
    ? incoming.maintenanceTasks.filter((t) => fleetIds.has(t.unit_id))
    : current.maintenanceTasks;

  const finalDeadlines = options.restoreData && Array.isArray(incoming.complianceDeadlines)
    ? incoming.complianceDeadlines.filter((d) => fleetIds.has(d.unit_id))
    : current.complianceDeadlines;

  const finalFuel = options.restoreData && Array.isArray(incoming.fuelMileageLogs)
    ? incoming.fuelMileageLogs.filter((f) => fleetIds.has(f.unit_id))
    : current.fuelMileageLogs;

  const workerIds = new Set(finalWorkers.map((w) => w.id));

  const finalAttendance = options.restoreData && Array.isArray(incoming.attendanceLogs)
    ? incoming.attendanceLogs.filter((a) => workerIds.has(a.worker_id))
    : current.attendanceLogs;

  const finalDocuments = options.restoreData && Array.isArray(incoming.documents)
    ? incoming.documents
    : (current.documents ?? []);

  const finalUsers = options.restoreData && Array.isArray(incoming.appUsers)
    ? incoming.appUsers
    : current.appUsers;

  const finalUserHashes = options.restoreData && incoming.userPasswordHashes
    ? incoming.userPasswordHashes
    : current.userPasswordHashes;

  const finalWorkerPinHashes = options.restoreData && incoming.workerPinHashes
    ? incoming.workerPinHashes
    : current.workerPinHashes;

  if (!isMariaDbConfigured()) {
    const nextStore: LocalStoreInternal = {
      stockpiles: finalStockpiles,
      stockMovements: finalMovements,
      productionLogs: finalProduction,
      fleetUnits: finalFleet,
      maintenanceTasks: finalMaint,
      complianceDeadlines: finalDeadlines,
      fuelMileageLogs: finalFuel,
      workers: finalWorkers,
      attendanceLogs: finalAttendance,
      documents: finalDocuments,
      appUsers: finalUsers,
      settings: finalSettings,
      _userPasswordHashes: finalUserHashes,
      _workerPinHashes: finalWorkerPinHashes,
    };
    ensureDefaultAdminLocal(nextStore);
    await writeLocalStore(nextStore);

    return {
      storageEngine: 'local-preview',
      restoredData: options.restoreData,
      restoredPhotos: options.restorePhotos,
      restoredConfig: options.restoreConfig,
      counts: {
        stockpiles: nextStore.stockpiles.length,
        stockMovements: nextStore.stockMovements.length,
        productionLogs: nextStore.productionLogs.length,
        fleetUnits: nextStore.fleetUnits.length,
        maintenanceTasks: nextStore.maintenanceTasks.length,
        complianceDeadlines: nextStore.complianceDeadlines.length,
        fuelMileageLogs: nextStore.fuelMileageLogs.length,
        workers: nextStore.workers.length,
        attendanceLogs: nextStore.attendanceLogs.length,
        appUsers: nextStore.appUsers.length,
        photosApplied,
      },
    };
  }

  await ensureMariaDbSchema({ force: true, seedIfEmpty: false });
  const pool = getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');

    if (options.restoreData) {
      await conn.execute('DELETE FROM attendance_logs');
      await conn.execute('DELETE FROM workers');
      await conn.execute('DELETE FROM fuel_mileage_logs');
      await conn.execute('DELETE FROM compliance_deadlines');
      await conn.execute('DELETE FROM maintenance_tasks');
      await conn.execute('DELETE FROM fleet_units');
      await conn.execute('DELETE FROM production_logs');
      await conn.execute('DELETE FROM stock_movements');
      await conn.execute('DELETE FROM stockpiles');
      await conn.execute('DELETE FROM documents');
      await conn.execute('DELETE FROM app_users');

      for (const sp of finalStockpiles) {
        await conn.execute(
          `INSERT INTO stockpiles (id, code, material_name, granulometry, zone_location, current_tons, density_t_m3, current_m3, max_capacity_tons, min_alert_tons, unit_price_eur, unit_cost_eur)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            sp.id,
            sp.code,
            sp.material_name,
            sp.granulometry,
            sp.zone_location,
            sp.current_tons,
            sp.density_t_m3,
            sp.current_m3,
            sp.max_capacity_tons,
            sp.min_alert_tons,
            sp.unit_price_eur,
            sp.unit_cost_eur,
          ],
        );
      }

      for (const mv of finalMovements) {
        await conn.execute(
          `INSERT INTO stock_movements (id, stockpile_id, movement_type, tons, reference_doc, destination_or_source, movement_date, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            mv.id,
            mv.stockpile_id,
            mv.movement_type,
            mv.tons,
            mv.reference_doc,
            mv.destination_or_source,
            toSqlDate(mv.movement_date),
            mv.notes ?? '',
          ],
        );
      }

      for (const pl of finalProduction) {
        await conn.execute(
          `INSERT INTO production_logs (id, batch_code, production_date, shift, stockpile_id, primary_machine, tons_produced, operating_hours, energy_cost_eur, blasting_cost_eur, wear_parts_cost_eur, labor_cost_eur, maintenance_alloc_eur, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            pl.id,
            pl.batch_code,
            toSqlDate(pl.production_date),
            pl.shift,
            pl.stockpile_id,
            pl.primary_machine,
            pl.tons_produced,
            pl.operating_hours,
            pl.energy_cost_eur,
            pl.blasting_cost_eur,
            pl.wear_parts_cost_eur,
            pl.labor_cost_eur,
            pl.maintenance_alloc_eur,
            pl.notes ?? '',
          ],
        );
      }

      for (const u of finalFleet) {
        await conn.execute(
          `INSERT INTO fleet_units (id, internal_code, category, brand_model, license_plate, vin_chassis, year, assigned_driver, quarry_zone, status, current_km, current_hours, fuel_type, acquisition_date, image_url, daily_notes, contract_provider, contract_start_date, contract_end_date, contract_rate_eur, contract_billing_unit, includes_driver, includes_fuel, includes_repairs, contract_notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            u.id,
            u.internal_code,
            u.category,
            u.brand_model,
            u.license_plate,
            u.vin_chassis,
            u.year,
            u.assigned_driver,
            u.quarry_zone,
            u.status,
            u.current_km,
            u.current_hours,
            u.fuel_type,
            toSqlDate(u.acquisition_date),
            u.image_url ?? '',
            u.daily_notes ?? '',
            u.contract_provider ?? null,
            u.contract_start_date ? toSqlDate(u.contract_start_date) : null,
            u.contract_end_date ? toSqlDate(u.contract_end_date) : null,
            u.contract_rate_eur ?? 0,
            u.contract_billing_unit ?? 'mes',
            u.includes_driver ? 1 : 0,
            u.includes_fuel ? 1 : 0,
            u.includes_repairs ? 1 : 0,
            u.contract_notes ?? '',
          ],
        );
      }

      for (const mt of finalMaint) {
        await conn.execute(
          `INSERT INTO maintenance_tasks (id, unit_id, task_type, title, description, status, priority, scheduled_date, completed_date, odometer_km, engine_hours, parts_cost_eur, labor_cost_eur, workshop_provider)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            mt.id,
            mt.unit_id,
            mt.task_type,
            mt.title,
            mt.description,
            mt.status,
            mt.priority,
            toSqlDate(mt.scheduled_date),
            mt.completed_date ? toSqlDate(mt.completed_date) : null,
            mt.odometer_km,
            mt.engine_hours,
            mt.parts_cost_eur,
            mt.labor_cost_eur,
            mt.workshop_provider,
          ],
        );
      }

      for (const dl of finalDeadlines) {
        await conn.execute(
          `INSERT INTO compliance_deadlines (id, unit_id, deadline_type, reference_number, issuer, due_date, alert_days_before, annual_cost_eur, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            dl.id,
            dl.unit_id,
            dl.deadline_type,
            dl.reference_number,
            dl.issuer,
            toSqlDate(dl.due_date),
            dl.alert_days_before,
            dl.annual_cost_eur,
            dl.status,
            dl.notes ?? '',
          ],
        );
      }

      for (const fl of finalFuel) {
        await conn.execute(
          `INSERT INTO fuel_mileage_logs (id, unit_id, log_date, odometer_km, km_traveled, engine_hours, hours_worked, fuel_liters, fuel_price_eur_l, total_fuel_cost_eur, other_expense_eur, driver_name, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            fl.id,
            fl.unit_id,
            toSqlDate(fl.log_date),
            fl.odometer_km,
            fl.km_traveled,
            fl.engine_hours,
            fl.hours_worked,
            fl.fuel_liters,
            fl.fuel_price_eur_l,
            fl.total_fuel_cost_eur,
            fl.other_expense_eur,
            fl.driver_name,
            fl.notes ?? '',
          ],
        );
      }

      for (const w of finalWorkers) {
        const pinHash = finalWorkerPinHashes[w.id] ?? null;
        await conn.execute(
          `INSERT INTO workers (id, employee_code, full_name, role_type, work_center, scheduled_shift, daily_contract_hours, pin_hash, photo_url, active, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            w.id,
            w.employee_code,
            w.full_name,
            w.role_type,
            w.work_center,
            w.scheduled_shift,
            w.daily_contract_hours,
            pinHash,
            w.photo_url ?? '',
            w.active ? 1 : 0,
            w.status ?? (w.active ? 'activo' : 'baja'),
          ],
        );
      }

      for (const al of finalAttendance) {
        await conn.execute(
          `INSERT INTO attendance_logs (id, worker_id, work_date, work_center, role_performed, labor, work_zone, used_equipment, used_unit_ids, shift_label, clock_in, clock_out, break_minutes, worked_hours, overtime_hours, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            al.id,
            al.worker_id,
            toSqlDate(al.work_date),
            al.work_center,
            al.role_performed,
            al.labor ?? '',
            al.work_zone ?? '',
            al.used_equipment ?? '',
            (al.used_unit_ids ?? []).join(','),
            al.shift_label,
            al.clock_in,
            al.clock_out ?? null,
            al.break_minutes,
            al.worked_hours,
            al.overtime_hours,
            al.status,
            al.notes ?? '',
          ],
        );
      }

      for (const doc of finalDocuments) {
        await conn.execute(
          `INSERT INTO documents (id, title, category, entity_type, entity_id, entity_name, file_url, file_name, file_size_kb, issue_date, expiry_date, tags, notes, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            doc.id,
            doc.title,
            doc.category,
            doc.entity_type,
            doc.entity_id ?? null,
            doc.entity_name ?? '',
            doc.file_url ?? null,
            doc.file_name ?? 'documento.pdf',
            Math.round(doc.file_size_kb ?? 0),
            toSqlDate(doc.issue_date),
            doc.expiry_date ? toSqlDate(doc.expiry_date) : null,
            Array.isArray(doc.tags) ? doc.tags.join(', ') : '',
            doc.notes ?? '',
            doc.uploaded_by ?? 'Administrador',
          ],
        );
      }

      for (const u of finalUsers) {
        const pwdHash = finalUserHashes[u.id] || hashSecret(getDefaultAdminPassword());
        await conn.execute(
          `INSERT INTO app_users (id, username, full_name, email, role, password_hash, active, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            u.id,
            u.username,
            u.full_name,
            u.email ?? '',
            u.role,
            pwdHash,
            u.active ? 1 : 0,
            toSqlDateTime(u.last_login_at),
          ],
        );
      }
    } else if (options.restorePhotos) {
      for (const w of finalWorkers) {
        await conn.execute('UPDATE workers SET photo_url = ? WHERE id = ?', [
          w.photo_url ?? '',
          w.id,
        ]);
      }
      for (const u of finalFleet) {
        await conn.execute('UPDATE fleet_units SET image_url = ? WHERE id = ?', [
          u.image_url ?? '',
          u.id,
        ]);
      }
    }

    if (options.restoreConfig || options.restorePhotos) {
      await conn.execute(
        `INSERT INTO erp_settings (id, settings_json)
         VALUES (1, ?)
         ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json)`,
        [JSON.stringify(finalSettings)],
      );
    }

    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    await conn.commit();
  } catch (err) {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => undefined);
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await ensureDefaultAdminMariaDb(pool);

  return {
    storageEngine: 'mariadb',
    restoredData: options.restoreData,
    restoredPhotos: options.restorePhotos,
    restoredConfig: options.restoreConfig,
    counts: {
      stockpiles: finalStockpiles.length,
      stockMovements: finalMovements.length,
      productionLogs: finalProduction.length,
      fleetUnits: finalFleet.length,
      maintenanceTasks: finalMaint.length,
      complianceDeadlines: finalDeadlines.length,
      fuelMileageLogs: finalFuel.length,
      workers: finalWorkers.length,
      attendanceLogs: finalAttendance.length,
      appUsers: finalUsers.length,
      photosApplied,
    },
  };
}
