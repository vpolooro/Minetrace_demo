import type {
  AppModuleId,
  AppUserRole,
  ModulePermissionAction,
  ModulePermissions,
  ModulePermissionsMap,
  ModuleSectionMap,
  RolePermissionsMap,
  UserPermissionsOverridesMap,
} from './types';

export interface AppUserRoleMeta {
  code: AppUserRole;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
}

export interface AppSectionMeta {
  id: string;
  label: string;
  description: string;
}

export interface AppModuleMeta {
  id: AppModuleId;
  label: string;
  shortLabel: string;
  description: string;
  sections: readonly AppSectionMeta[];
}

export const APP_USER_ROLE_CODES: readonly AppUserRole[] = [
  'administrador',
  'gerente',
  'ingeniero_minas',
  'encargado',
  'administrativo',
  'taller',
  'consulta',
] as const;

export const APP_USER_ROLES: readonly AppUserRoleMeta[] = [
  {
    code: 'administrador',
    label: 'Administrador',
    shortLabel: 'Admin',
    description: 'Control total del sistema, usuarios, permisos y configuración global',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  {
    code: 'gerente',
    label: 'Gerente / Jefe de Cantera',
    shortLabel: 'Gerente',
    description: 'Dirección de explotación: lectura, alta y edición en todos los apartados operativos',
    badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-300',
  },
  {
    code: 'ingeniero_minas',
    label: 'Ingeniero de Minas',
    shortLabel: 'Ing. Minas',
    description: 'Dirección facultativa y técnica: producción, acopios, planos de zonas y supervisión',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300',
  },
  {
    code: 'encargado',
    label: 'Encargado de Turno',
    shortLabel: 'Encargado',
    description: 'Gestión operativa diaria: producción, movimientos de acopio, flota y presencia',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  },
  {
    code: 'administrativo',
    label: 'Administrativo / Báscula',
    shortLabel: 'Administrativo',
    description: 'Control de acopios, albaranes, presencia laboral y seguimiento general',
    badgeClass: 'bg-purple-100 text-purple-900 border-purple-300',
  },
  {
    code: 'taller',
    label: 'Jefe de Taller / Flota',
    shortLabel: 'Taller / Flota',
    description: 'Mantenimiento preventivo/correctivo, repostajes, vencimientos y estado de flota',
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
  },
  {
    code: 'consulta',
    label: 'Consulta (Solo Lectura)',
    shortLabel: 'Consulta',
    description: 'Visualización de informes, planos y registros sin permisos de creación ni modificación',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
] as const;

export const APP_MODULES: readonly AppModuleMeta[] = [
  {
    id: 'resumen',
    label: 'Resumen Operativo',
    shortLabel: 'Resumen',
    description: 'Panel general, KPIs y matriz visual de zonas de trabajo',
    sections: [
      {
        id: 'zonas_matriz',
        label: 'Matriz visual de zonas',
        description: 'Tira superior con fotos de zonas de trabajo y globos en zoom',
      },
      {
        id: 'zonas_acopio_matriz',
        label: 'Matriz visual de zonas de acopio',
        description: 'Tira con fotografías y poligonales de zonas de acopio',
      },
      {
        id: 'kpis',
        label: 'Indicadores clave (KPIs)',
        description: 'Existencias, coste medio, disponibilidad de flota y alertas',
      },
      {
        id: 'alertas',
        label: 'Avisos de vencimientos y stock',
        description: 'ITV, seguros y acopios por debajo del stock mínimo',
      },
      {
        id: 'flota_taller',
        label: 'Flota en taller o avería',
        description: 'Unidades con intervención activa o incidencia abierta',
      },
      {
        id: 'resumen_acopios',
        label: 'Resumen de acopios y márgenes',
        description: 'Tabla económica y volumétrica por granulometría',
      },
    ],
  },
  {
    id: 'maquinaria',
    label: 'Maquinaria y Producción',
    shortLabel: 'Maquinaria',
    description: 'Partes de producción, costes €/t y horas de planta',
    sections: [
      {
        id: 'kpis',
        label: 'Indicadores de producción',
        description: 'Toneladas acumuladas, rendimiento t/h y coste unitario',
      },
      {
        id: 'estructura_costes',
        label: 'Estructura de costes',
        description: 'Desglose proporcional entre voladura, energía, desgaste y mano de obra',
      },
      {
        id: 'partes_produccion',
        label: 'Partes diarios y lotes',
        description: 'Tabla ordenable de partes diarios de maquinaria y planta',
      },
    ],
  },
  {
    id: 'inventario',
    label: 'Acopios e Inventario',
    shortLabel: 'Acopios',
    description: 'Existencias de áridos, movimientos de entrada/salida y plano de acopios',
    sections: [
      {
        id: 'zonas_acopio_matriz',
        label: 'Matriz visual de zonas de acopio',
        description: 'Tira superior con fotografías y poligonales de zonas de acopio',
      },
      {
        id: 'plano_acopios',
        label: 'Plano interactivo de acopios',
        description: 'Pestaña de plano con zoom, etiquetas y pantalla completa',
      },
      {
        id: 'grafica_existencias',
        label: 'Gráfica de existencias (m³ / t)',
        description: 'Barras verticales comparativas de todos los acopios',
      },
      {
        id: 'fichas_acopios',
        label: 'Fichas de acopios y márgenes',
        description: 'Tarjetas individuales con densidad, coste, PVP y margen bruto',
      },
      {
        id: 'registro_movimientos',
        label: 'Registro de entradas y salidas',
        description: 'Histórico de albaranes, pesajes de báscula y ajustes',
      },
    ],
  },
  {
    id: 'flota',
    label: 'Flotas de Vehículos',
    shortLabel: 'Flota',
    description: 'Vehículos, maquinaria, taller, combustible y vencimientos',
    sections: [
      {
        id: 'unidades',
        label: 'Vehículos y Máquinas',
        description: 'Listado de flota propia, alquiler y contrata con fichas',
      },
      {
        id: 'mantenimiento',
        label: 'Mantenimiento y Plazos',
        description: 'Órdenes de taller, preventivos, ITV y vencimientos legales',
      },
      {
        id: 'consumos',
        label: 'Consumos y Comparativa',
        description: 'Repostajes, kilómetros/horas y análisis de gasto de combustible',
      },
    ],
  },
  {
    id: 'presencia',
    label: 'Control de Presencia',
    shortLabel: 'Presencia',
    description: 'Fichajes de jornada, horas extras y globos de ubicación en zonas',
    sections: [
      {
        id: 'zonas_matriz',
        label: 'Matriz visual de zonas',
        description: 'Tira superior con fotos de zonas de trabajo y globos',
      },
      {
        id: 'plano_zonas',
        label: 'Plano de zonas y globos',
        description: 'Pestaña de plano fotográfico con colocación de personal por zona',
      },
      {
        id: 'portal_trabajadores',
        label: 'Acceso al Portal de Trabajadores',
        description: 'Banner con enlace directo al portal de fichaje por PIN',
      },
      {
        id: 'kpis',
        label: 'Indicadores de presencia',
        description: 'Personal activo ahora, horas trabajadas y horas extra',
      },
      {
        id: 'terminal_fichaje',
        label: 'Terminal de fichaje y activos',
        description: 'Fichaje rápido de entrada/salida y listado en jornada',
      },
      {
        id: 'computo_horas',
        label: 'Cómputo de horas por trabajador',
        description: 'Resumen agregado de jornadas, horas trabajadas y extras',
      },
      {
        id: 'registro_fichajes',
        label: 'Registro detallado de fichajes',
        description: 'Tabla completa con fechas, puestos, zonas y equipos usados',
      },
    ],
  },
  {
    id: 'documentos',
    label: 'Gestión Documental',
    shortLabel: 'Documentos',
    description: 'Certificados de calidad, ambiental, permisos y registros de PRL en Cloud',
    sections: [
      {
        id: 'kpis',
        label: 'Resumen por categoría documental',
        description: 'Contadores de certificados de calidad, ambiental, permisos y PRL',
      },
      {
        id: 'listado_documentos',
        label: 'Repositorio documental Cloud',
        description: 'Buscador, filtros por cantera/máquina/cliente y consulta de archivos',
      },
    ],
  },
  {
    id: 'administracion',
    label: 'Administración',
    shortLabel: 'Administración',
    description: 'Altas maestras, usuarios, permisos, editor de planos y parámetros',
    sections: [
      {
        id: 'empresa',
        label: 'Empresa y Editor de Zonas',
        description: 'Datos fiscales, turnos, puestos y editor de plano de trabajo',
      },
      {
        id: 'aplicacion',
        label: 'Aplicación, SQL y SMTP',
        description: 'Logotipo, nombre de app, servidor MariaDB y correo',
      },
      {
        id: 'maquinaria',
        label: 'Parámetros de Maquinaria',
        description: 'Costes objetivo, equipos de planta y turnos',
      },
      {
        id: 'inventario',
        label: 'Acopios y Editor de Planos',
        description: 'Catálogo de materiales, zonas de acopio y trazado de polígonos',
      },
      {
        id: 'flota',
        label: 'Parámetros de Flota',
        description: 'Preavisos legales, intervalos preventivos y precios gasóleo',
      },
      {
        id: 'presencia',
        label: 'Parámetros de Presencia',
        description: 'Jornada estándar, pausas y reglas del portal móvil',
      },
      {
        id: 'usuarios',
        label: 'Usuarios ERP y Permisos',
        description: 'Cuentas de acceso, roles y visibilidad de apartados/secciones',
      },
      {
        id: 'trabajadores',
        label: 'Gestión de Trabajadores',
        description: 'Altas/bajas de plantilla, foto carnet y PIN de fichaje',
      },
    ],
  },
] as const;

export function getModuleMeta(moduleId: AppModuleId): AppModuleMeta {
  return APP_MODULES.find((m) => m.id === moduleId) ?? APP_MODULES[0];
}

export function buildDefaultSections(
  moduleId: AppModuleId,
  defaultValue = true,
): ModuleSectionMap {
  const mod = getModuleMeta(moduleId);
  const map: ModuleSectionMap = {};
  for (const sec of mod.sections) {
    map[sec.id] = defaultValue;
  }
  return map;
}

function makePerms(
  moduleId: AppModuleId,
  read: boolean,
  create: boolean,
  modify: boolean,
): ModulePermissions {
  return {
    read,
    create: read && create,
    modify: read && modify,
    sections: buildDefaultSections(moduleId, read),
  };
}

export const DEFAULT_ROLE_PERMISSIONS: RolePermissionsMap = {
  administrador: {
    resumen: makePerms('resumen', true, true, true),
    maquinaria: makePerms('maquinaria', true, true, true),
    inventario: makePerms('inventario', true, true, true),
    flota: makePerms('flota', true, true, true),
    presencia: makePerms('presencia', true, true, true),
    documentos: makePerms('documentos', true, true, true),
    administracion: makePerms('administracion', true, true, true),
  },
  gerente: {
    resumen: makePerms('resumen', true, true, true),
    maquinaria: makePerms('maquinaria', true, true, true),
    inventario: makePerms('inventario', true, true, true),
    flota: makePerms('flota', true, true, true),
    presencia: makePerms('presencia', true, true, true),
    documentos: makePerms('documentos', true, true, true),
    administracion: makePerms('administracion', true, false, false),
  },
  ingeniero_minas: {
    resumen: makePerms('resumen', true, false, false),
    maquinaria: makePerms('maquinaria', true, true, true),
    inventario: makePerms('inventario', true, true, true),
    flota: makePerms('flota', true, false, false),
    presencia: makePerms('presencia', true, true, true),
    documentos: makePerms('documentos', true, true, true),
    administracion: makePerms('administracion', false, false, false),
  },
  encargado: {
    resumen: makePerms('resumen', true, false, false),
    maquinaria: makePerms('maquinaria', true, true, true),
    inventario: makePerms('inventario', true, true, true),
    flota: makePerms('flota', true, true, true),
    presencia: makePerms('presencia', true, true, true),
    documentos: makePerms('documentos', true, true, false),
    administracion: makePerms('administracion', false, false, false),
  },
  administrativo: {
    resumen: makePerms('resumen', true, false, false),
    maquinaria: makePerms('maquinaria', true, false, false),
    inventario: makePerms('inventario', true, true, true),
    flota: makePerms('flota', true, false, false),
    presencia: makePerms('presencia', true, true, true),
    documentos: makePerms('documentos', true, true, true),
    administracion: makePerms('administracion', false, false, false),
  },
  taller: {
    resumen: makePerms('resumen', true, false, false),
    maquinaria: makePerms('maquinaria', true, false, false),
    inventario: makePerms('inventario', false, false, false),
    flota: makePerms('flota', true, true, true),
    presencia: makePerms('presencia', true, true, false),
    documentos: makePerms('documentos', true, true, false),
    administracion: makePerms('administracion', false, false, false),
  },
  consulta: {
    resumen: makePerms('resumen', true, false, false),
    maquinaria: makePerms('maquinaria', true, false, false),
    inventario: makePerms('inventario', true, false, false),
    flota: makePerms('flota', true, false, false),
    presencia: makePerms('presencia', true, false, false),
    documentos: makePerms('documentos', true, false, false),
    administracion: makePerms('administracion', false, false, false),
  },
};

export function getAppUserRoleLabel(role: AppUserRole | string): string {
  const found = APP_USER_ROLES.find((r) => r.code === role);
  return found ? found.label : role;
}

export function getAppUserRoleMeta(role: AppUserRole | string): AppUserRoleMeta {
  return APP_USER_ROLES.find((r) => r.code === role) ?? APP_USER_ROLES[APP_USER_ROLES.length - 1];
}

function sanitizeSingleModulePermissions(
  moduleId: AppModuleId,
  modRaw: Partial<ModulePermissions> | undefined,
  defaults: ModulePermissions | undefined,
): ModulePermissions {
  const safeDefaults = defaults ?? makePerms(moduleId, false, false, false);
  const read = typeof modRaw?.read === 'boolean' ? modRaw.read : safeDefaults.read;
  const create = read
    ? typeof modRaw?.create === 'boolean'
      ? modRaw.create
      : safeDefaults.create
    : false;
  const modify = read
    ? typeof modRaw?.modify === 'boolean'
      ? modRaw.modify
      : safeDefaults.modify
    : false;

  const modMeta = getModuleMeta(moduleId);
  const rawSections =
    modRaw?.sections && typeof modRaw.sections === 'object'
      ? (modRaw.sections as Record<string, unknown>)
      : undefined;

  const sections: ModuleSectionMap = {};
  for (const sec of modMeta.sections) {
    if (!read) {
      sections[sec.id] = false;
    } else if (rawSections && typeof rawSections[sec.id] === 'boolean') {
      sections[sec.id] = rawSections[sec.id] as boolean;
    } else if (safeDefaults.sections && typeof safeDefaults.sections[sec.id] === 'boolean') {
      sections[sec.id] = safeDefaults.sections[sec.id];
    } else {
      sections[sec.id] = true;
    }
  }

  return { read, create, modify, sections };
}

export function sanitizeModulePermissionsMap(
  raw: unknown,
  fallback: ModulePermissionsMap,
): ModulePermissionsMap {
  const rawObj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const moduleMap = {} as ModulePermissionsMap;

  for (const mod of APP_MODULES) {
    const modRaw =
      rawObj[mod.id] && typeof rawObj[mod.id] === 'object'
        ? (rawObj[mod.id] as Partial<ModulePermissions>)
        : undefined;
    moduleMap[mod.id] = sanitizeSingleModulePermissions(mod.id, modRaw, fallback[mod.id]);
  }

  return moduleMap;
}

export function sanitizeRolePermissions(raw: unknown): RolePermissionsMap {
  const result = {} as RolePermissionsMap;
  const rawObj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  for (const role of APP_USER_ROLE_CODES) {
    result[role] = sanitizeModulePermissionsMap(rawObj[role], DEFAULT_ROLE_PERMISSIONS[role]);
  }

  // Safeguard: Administrator ALWAYS retains full access to Administration and the Users/Permissions section.
  result.administrador.administracion = {
    read: true,
    create: true,
    modify: true,
    sections: {
      ...buildDefaultSections('administracion', true),
      ...(result.administrador.administracion.sections ?? {}),
      usuarios: true,
    },
  };

  return result;
}

export function sanitizeUserPermissions(
  raw: unknown,
  roleMatrix?: RolePermissionsMap,
): UserPermissionsOverridesMap {
  if (!raw || typeof raw !== 'object') return {};
  const rawObj = raw as Record<string, unknown>;
  const fallbackBase = roleMatrix
    ? sanitizeRolePermissions(roleMatrix).consulta
    : DEFAULT_ROLE_PERMISSIONS.consulta;

  const cleaned: UserPermissionsOverridesMap = {};
  let count = 0;

  for (const [key, val] of Object.entries(rawObj)) {
    if (!/^\d+$/.test(key)) continue;
    if (!val || typeof val !== 'object') continue;
    cleaned[key] = sanitizeModulePermissionsMap(val, fallbackBase);
    count++;
    if (count >= 200) break;
  }

  return cleaned;
}

export function getModulePermissions(
  role: AppUserRole | string | undefined,
  moduleId: AppModuleId,
  customMatrix?: RolePermissionsMap,
  userPermissions?: UserPermissionsOverridesMap,
  userId?: number,
): ModulePermissions {
  if (!role) {
    return {
      read: false,
      create: false,
      modify: false,
      sections: buildDefaultSections(moduleId, false),
    };
  }

  const safeRole = (
    APP_USER_ROLE_CODES.includes(role as AppUserRole) ? role : 'consulta'
  ) as AppUserRole;

  const matrix = customMatrix ? sanitizeRolePermissions(customMatrix) : DEFAULT_ROLE_PERMISSIONS;
  const userKey = userId !== undefined && userId !== null ? String(userId) : '';
  const userOverrideMap =
    userKey && userPermissions && userPermissions[userKey]
      ? sanitizeModulePermissionsMap(userPermissions[userKey], matrix[safeRole])
      : undefined;

  const rawPerms = userOverrideMap?.[moduleId] ?? matrix[safeRole]?.[moduleId] ?? DEFAULT_ROLE_PERMISSIONS[safeRole][moduleId];

  // Safeguard: Administrator ALWAYS retains full access to Administration & Users/Permissions.
  if (safeRole === 'administrador' && moduleId === 'administracion') {
    return {
      read: true,
      create: true,
      modify: true,
      sections: {
        ...buildDefaultSections('administracion', true),
        ...(rawPerms.sections ?? {}),
        usuarios: true,
      },
    };
  }

  return sanitizeSingleModulePermissions(moduleId, rawPerms, DEFAULT_ROLE_PERMISSIONS[safeRole][moduleId]);
}

export function hasModulePermission(
  role: AppUserRole | string | undefined,
  moduleId: AppModuleId,
  action: ModulePermissionAction,
  customMatrix?: RolePermissionsMap,
  userPermissions?: UserPermissionsOverridesMap,
  userId?: number,
): boolean {
  const perms = getModulePermissions(role, moduleId, customMatrix, userPermissions, userId);
  return perms[action];
}

export function canViewSection(
  perms: ModulePermissions | undefined,
  sectionId: string,
): boolean {
  if (!perms) return true;
  if (!perms.read) return false;
  if (!perms.sections) return true;
  return perms.sections[sectionId] !== false;
}
