export type MovementType = 'entrada' | 'salida' | 'ajuste';
export type ShiftType = 'Mañana' | 'Tarde' | 'Noche';
export type FleetCategory = 'coche' | 'furgoneta' | 'camion' | 'maquina' | 'alquiler' | 'contrata';
export type ContractBillingUnit = 'dia' | 'semana' | 'mes' | 'hora' | 'total';
export type FleetStatus = 'operativo' | 'mantenimiento' | 'averia' | 'baja';
export type FuelType = 'Gasóleo A' | 'Gasóleo B' | 'Eléctrico' | 'Híbrido';
export type MaintenanceType = 'preventivo' | 'correctivo' | 'averia' | 'revision';
export type MaintenanceStatus = 'previsto' | 'en_curso' | 'completado';
export type MaintenancePriority = 'baja' | 'media' | 'alta' | 'critica';
export type DeadlineType =
  | 'ITV'
  | 'Seguro'
  | 'Tarjeta Transporte'
  | 'Tacógrafo'
  | 'Revisión Oficial'
  | 'Certificado CE / Industria'
  | 'Otro';
export type DeadlineStatus = 'vigente' | 'renovado' | 'vencido';

export interface Stockpile {
  id: number;
  code: string;
  material_name: string;
  granulometry: string;
  zone_location: string;
  current_tons: number;
  density_t_m3: number;
  current_m3: number;
  max_capacity_tons: number;
  min_alert_tons: number;
  unit_price_eur: number;
  unit_cost_eur: number;
  updated_at: string;
}

export interface StockMovement {
  id: number;
  stockpile_id: number;
  movement_type: MovementType;
  tons: number;
  reference_doc: string;
  destination_or_source: string;
  movement_date: string;
  notes: string;
  created_at: string;
}

export interface ProductionLog {
  id: number;
  batch_code: string;
  production_date: string;
  shift: ShiftType;
  stockpile_id: number;
  primary_machine: string;
  tons_produced: number;
  operating_hours: number;
  energy_cost_eur: number;
  blasting_cost_eur: number;
  wear_parts_cost_eur: number;
  labor_cost_eur: number;
  maintenance_alloc_eur: number;
  notes: string;
  created_at: string;
}

export interface FleetUnit {
  id: number;
  internal_code: string;
  category: FleetCategory;
  brand_model: string;
  license_plate: string;
  vin_chassis: string;
  year: number;
  assigned_driver: string;
  quarry_zone: string;
  status: FleetStatus;
  current_km: number;
  current_hours: number;
  fuel_type: FuelType;
  acquisition_date: string;
  image_url: string;
  daily_notes: string;
  contract_provider?: string;
  contract_start_date?: string;
  contract_end_date?: string;
  contract_rate_eur?: number;
  contract_billing_unit?: ContractBillingUnit;
  includes_driver?: boolean;
  includes_fuel?: boolean;
  includes_repairs?: boolean;
  contract_notes?: string;
  updated_at: string;
}

export interface MaintenanceTask {
  id: number;
  unit_id: number;
  task_type: MaintenanceType;
  title: string;
  description: string;
  status: MaintenanceStatus;
  priority: MaintenancePriority;
  scheduled_date: string;
  completed_date: string | null;
  odometer_km: number;
  engine_hours: number;
  parts_cost_eur: number;
  labor_cost_eur: number;
  workshop_provider: string;
  created_at: string;
}

export interface ComplianceDeadline {
  id: number;
  unit_id: number;
  deadline_type: DeadlineType;
  reference_number: string;
  issuer: string;
  due_date: string;
  alert_days_before: number;
  annual_cost_eur: number;
  status: DeadlineStatus;
  notes: string;
}

export interface FuelMileageLog {
  id: number;
  unit_id: number;
  log_date: string;
  odometer_km: number;
  km_traveled: number;
  engine_hours: number;
  hours_worked: number;
  fuel_liters: number;
  fuel_price_eur_l: number;
  total_fuel_cost_eur: number;
  other_expense_eur: number;
  driver_name: string;
  notes: string;
}

export type WorkerRole = string;
export type AttendanceStatus = 'en_jornada' | 'completado' | 'ausencia' | 'incidencia';

export interface WorkerRoleConfig {
  code: string;
  label: string;
  description: string;
  active: boolean;
}

export type WorkerStatus = 'activo' | 'baja' | 'baja_enfermedad' | 'vacaciones';

export interface Worker {
  id: number;
  employee_code: string;
  full_name: string;
  role_type: WorkerRole;
  work_center: string;
  scheduled_shift: string;
  daily_contract_hours: number;
  photo_url?: string;
  active: boolean;
  status: WorkerStatus;
  has_pin?: boolean;
}

export interface AttendanceLog {
  id: number;
  worker_id: number;
  work_date: string;
  work_center: string;
  role_performed: WorkerRole;
  labor?: string;
  work_zone: string;
  used_equipment: string;
  used_unit_ids: number[];
  shift_label: string;
  clock_in: string;
  clock_out: string | null;
  break_minutes: number;
  worked_hours: number;
  overtime_hours: number;
  status: AttendanceStatus;
  notes: string;
}

export type AppUserRole =
  | 'administrador'
  | 'gerente'
  | 'ingeniero_minas'
  | 'encargado'
  | 'administrativo'
  | 'taller'
  | 'consulta';

export type AppModuleId =
  | 'resumen'
  | 'maquinaria'
  | 'inventario'
  | 'flota'
  | 'presencia'
  | 'documentos'
  | 'administracion';

export type DocumentCategory = 'Calidad' | 'Ambiental' | 'Permisos' | 'PRL' | 'Otro';
export type DocumentEntityType = 'cantera' | 'maquina' | 'cliente' | 'general';

export interface DocumentItem {
  id: number;
  title: string;
  category: DocumentCategory;
  entity_type: DocumentEntityType;
  entity_id?: number;
  entity_name: string;
  file_url?: string;
  file_name: string;
  file_size_kb: number;
  issue_date: string;
  expiry_date?: string | null;
  tags: string[];
  notes: string;
  uploaded_by: string;
  created_at: string;
}

export type ModulePermissionAction = 'read' | 'create' | 'modify';

export type ModuleSectionMap = Record<string, boolean>;

export interface ModulePermissions {
  read: boolean;
  create: boolean;
  modify: boolean;
  sections?: ModuleSectionMap;
}

export type ModulePermissionsMap = Record<AppModuleId, ModulePermissions>;

export type RolePermissionsMap = Record<AppUserRole, ModulePermissionsMap>;

/**
 * Optional per-user access overrides keyed by String(userId).
 * When present for a user, overrides their role's module & section visibility/permissions.
 */
export type UserPermissionsOverridesMap = Record<string, ModulePermissionsMap>;

export interface AppUser {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: AppUserRole;
  active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export type SmtpEncryption = 'tls' | 'ssl' | 'none';

export interface MapPoint {
  x: number;
  y: number;
}

export interface WorkZonePerimeter {
  id: string;
  zone_name: string;
  color: string;
  points: MapPoint[];
  notes?: string;
}

export interface WorkerMapPin {
  worker_id: number;
  work_date: string;
  zone_id?: string;
  zone_name?: string;
  x: number;
  y: number;
  note?: string;
}

export interface WorkCenterMapConfig {
  work_center: string;
  photo_url: string;
  zones: WorkZonePerimeter[];
  worker_pins: WorkerMapPin[];
  updated_at?: string;
}

export interface StockpileMapPolygon {
  id: string;
  stockpile_id: number;
  color: string;
  points: MapPoint[];
  notes?: string;
}

export interface StockpileZoneMapConfig {
  stockpile_zone: string;
  photo_url: string;
  polygons: StockpileMapPolygon[];
  updated_at?: string;
}

export interface ErpSettings {
  general: {
    company_name: string;
    company_logo_url?: string;
    quarry_cif: string;
    address: string;
    phone: string;
    email: string;
    website: string;
    work_centers: string[];
    work_zones: string[];
    worker_roles: WorkerRoleConfig[];
    worker_labores: string[];
    work_center_maps?: WorkCenterMapConfig[];
  };
  app_config: {
    app_name: string;
    logo_url: string;
    sql: {
      host: string;
      port: number;
      database: string;
      user: string;
      use_ssl: boolean;
      auto_sync?: boolean;
    };
    smtp: {
      enabled: boolean;
      host: string;
      port: number;
      encryption: SmtpEncryption;
      user: string;
      from_name: string;
      from_email: string;
      alerts_recipient_email: string;
    };
  };
  inventory: {
    default_min_alert_pct: number;
    default_capacity_tons: number;
    require_reference_doc: boolean;
    material_categories: string[];
    stockpile_zones: string[];
    stockpile_zone_maps?: StockpileZoneMapConfig[];
  };
  machinery: {
    target_cost_per_ton_eur: number;
    default_min_alert_pct: number;
    plant_equipment_presets: string[];
    default_shifts: string[];
  };
  fleet: {
    default_alert_days_before: number;
    preventive_interval_hours: number;
    preventive_interval_km: number;
    default_fuel_price_b: number;
    default_fuel_price_a: number;
  };
  presence: {
    default_daily_hours: number;
    default_break_minutes: number;
    allow_worker_manual_hours: boolean;
    require_zone_and_equipment: boolean;
  };
  role_permissions?: RolePermissionsMap;
  user_permissions?: UserPermissionsOverridesMap;
}

export interface AuthUserSession {
  type: 'erp_user';
  userId: number;
  username: string;
  fullName: string;
  role: AppUserRole;
}

export interface AuthWorkerSession {
  type: 'worker';
  workerId: number;
  employeeCode: string;
  fullName: string;
  roleType: WorkerRole;
}

export interface WorkerDirectoryItem {
  id: number;
  employee_code: string;
  full_name: string;
  role_type: WorkerRole;
  work_center: string;
  photo_url?: string;
  has_pin: boolean;
}

export interface WorkerPortalData {
  storageEngine: 'mariadb' | 'local-preview';
  worker: Worker;
  fleetUnits: Pick<FleetUnit, 'id' | 'internal_code' | 'category' | 'brand_model' | 'license_plate' | 'quarry_zone' | 'status'>[];
  logs: AttendanceLog[];
  settings: ErpSettings;
}

export interface ErpSnapshot {
  storageEngine: 'mariadb' | 'local-preview';
  stockpiles: Stockpile[];
  stockMovements: StockMovement[];
  productionLogs: ProductionLog[];
  fleetUnits: FleetUnit[];
  maintenanceTasks: MaintenanceTask[];
  complianceDeadlines: ComplianceDeadline[];
  fuelMileageLogs: FuelMileageLog[];
  workers: Worker[];
  attendanceLogs: AttendanceLog[];
  documents: DocumentItem[];
  appUsers: AppUser[];
  settings: ErpSettings;
}
