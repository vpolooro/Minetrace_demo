import type {
  ComplianceDeadline,
  ContractBillingUnit,
  FleetCategory,
  FleetStatus,
  ProductionLog,
  WorkerRoleConfig,
} from './types';

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatCurrency(value: number, decimals = 2): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatDateEs(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function daysUntil(dateStr: string): number {
  const target = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  const now = new Date('2026-12-15T00:00:00');
  const diffMs = target.getTime() - now.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function getDeadlineSeverity(deadline: ComplianceDeadline): {
  level: 'vencido' | 'proximo' | 'vigente';
  daysLeft: number;
  label: string;
} {
  const daysLeft = daysUntil(deadline.due_date);
  if (deadline.status === 'vencido' || daysLeft < 0) {
    return {
      level: 'vencido',
      daysLeft,
      label: daysLeft < 0 ? `Vencido hace ${Math.abs(daysLeft)} d` : 'Vencido',
    };
  }
  if (daysLeft <= deadline.alert_days_before) {
    return {
      level: 'proximo',
      daysLeft,
      label: daysLeft === 0 ? 'Vence hoy' : `En ${daysLeft} días`,
    };
  }
  return {
    level: 'vigente',
    daysLeft,
    label: `Vigente (${daysLeft} d)`,
  };
}

export const CATEGORY_LABELS: Record<FleetCategory, string> = {
  coche: 'Coche',
  furgoneta: 'Furgoneta',
  camion: 'Camión',
  maquina: 'Máquina',
  alquiler: 'Alquiler',
  contrata: 'Contrata',
};

export const CONTRACT_BILLING_LABELS: Record<ContractBillingUnit, string> = {
  dia: '€/día',
  semana: '€/semana',
  mes: '€/mes',
  hora: '€/hora',
  total: '€ total',
};

export const STATUS_LABELS: Record<FleetStatus, string> = {
  operativo: 'Operativo',
  mantenimiento: 'En mantenimiento',
  averia: 'Avería',
  baja: 'Baja',
};

export const FALLBACK_WORKER_ROLES: WorkerRoleConfig[] = [
  {
    code: 'maquinista',
    label: 'Maquinista',
    description: 'Operación de excavadoras, palas cargadoras y maquinaria pesada',
    active: true,
  },
  {
    code: 'conductor',
    label: 'Conductor',
    description: 'Conducción de dumpers, bañeras y transporte de áridos',
    active: true,
  },
  {
    code: 'planta',
    label: 'Personal de Planta',
    description: 'Operación de plantas de trituración, cribado, lavado y taller',
    active: true,
  },
  {
    code: 'administracion',
    label: 'Administración',
    description: 'Báscula, oficina técnica y gestión administrativa',
    active: true,
  },
  {
    code: 'gerente_cantera',
    label: 'Gerente / Jefe de Cantera',
    description: 'Dirección de explotación, coordinación general y supervisión de cantera',
    active: true,
  },
  {
    code: 'ingeniero_minas',
    label: 'Ingeniero de Minas',
    description: 'Dirección facultativa, diseño de frentes, voladuras, seguridad minera y calidad',
    active: true,
  },
];

export function getConfiguredWorkerRoles(
  roles?: WorkerRoleConfig[],
  onlyActive = false,
): WorkerRoleConfig[] {
  const list = roles && roles.length > 0 ? roles : FALLBACK_WORKER_ROLES;
  if (!onlyActive) return list;
  const active = list.filter((r) => r.active);
  return active.length > 0 ? active : list;
}

export function getWorkerRoleLabel(roleCode: string, roles?: WorkerRoleConfig[]): string {
  const list = roles && roles.length > 0 ? roles : FALLBACK_WORKER_ROLES;
  const found = list.find((r) => r.code === roleCode);
  if (found) return found.label;
  const fallbackFound = FALLBACK_WORKER_ROLES.find((r) => r.code === roleCode);
  if (fallbackFound) return fallbackFound.label;
  if (!roleCode) return 'Sin puesto';
  return roleCode
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function calcProductionTotalCost(log: ProductionLog): number {
  return (
    log.energy_cost_eur +
    log.blasting_cost_eur +
    log.wear_parts_cost_eur +
    log.labor_cost_eur +
    log.maintenance_alloc_eur
  );
}
