-- ============================================================================
-- CanteraGestión ERP — Esquema Completo para MariaDB (10.6+ / 11.x)
-- Motor: InnoDB | Codificación: utf8mb4_unicode_ci
-- ============================================================================

CREATE DATABASE IF NOT EXISTS cantera_erp
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE cantera_erp;

-- 1. Acopios y Existencias de Áridos
CREATE TABLE IF NOT EXISTS stockpiles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  material_name VARCHAR(120) NOT NULL,
  granulometry VARCHAR(40) NOT NULL,
  zone_location VARCHAR(100) NOT NULL,
  current_tons DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  density_t_m3 DECIMAL(6,3) NOT NULL DEFAULT 1.600,
  current_m3 DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  max_capacity_tons DECIMAL(12,2) NOT NULL,
  min_alert_tons DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  unit_price_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  unit_cost_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_stockpiles_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Movimientos de Inventario (Entradas por Producción / Salidas por Albarán)
CREATE TABLE IF NOT EXISTS stock_movements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  stockpile_id INT NOT NULL,
  movement_type ENUM('entrada', 'salida', 'ajuste') NOT NULL,
  tons DECIMAL(12,2) NOT NULL,
  reference_doc VARCHAR(80) NOT NULL,
  destination_or_source VARCHAR(140) NOT NULL,
  movement_date DATE NOT NULL,
  notes VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_movements_stockpile FOREIGN KEY (stockpile_id) REFERENCES stockpiles(id) ON DELETE CASCADE,
  INDEX idx_movements_date (movement_date),
  INDEX idx_movements_stockpile (stockpile_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Partes de Producción de Maquinaria y Desglose de Costes
CREATE TABLE IF NOT EXISTS production_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_code VARCHAR(40) NOT NULL,
  production_date DATE NOT NULL,
  shift ENUM('Mañana', 'Tarde', 'Noche') NOT NULL,
  stockpile_id INT NOT NULL,
  primary_machine VARCHAR(120) NOT NULL,
  tons_produced DECIMAL(12,2) NOT NULL,
  operating_hours DECIMAL(8,2) NOT NULL,
  energy_cost_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  blasting_cost_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  wear_parts_cost_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  labor_cost_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  maintenance_alloc_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  notes VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_prod_stockpile FOREIGN KEY (stockpile_id) REFERENCES stockpiles(id) ON DELETE CASCADE,
  INDEX idx_prod_date (production_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Ficha Unificada de Flota (Coches, Furgonetas, Camiones, Máquinas, Alquiler y Contrata)
CREATE TABLE IF NOT EXISTS fleet_units (
  id INT AUTO_INCREMENT PRIMARY KEY,
  internal_code VARCHAR(32) NOT NULL UNIQUE,
  category ENUM('coche', 'furgoneta', 'camion', 'maquina', 'alquiler', 'contrata') NOT NULL,
  brand_model VARCHAR(120) NOT NULL,
  license_plate VARCHAR(32) NOT NULL,
  vin_chassis VARCHAR(64) NOT NULL UNIQUE,
  year INT NOT NULL,
  assigned_driver VARCHAR(100) NOT NULL,
  quarry_zone VARCHAR(100) NOT NULL,
  status ENUM('operativo', 'mantenimiento', 'averia', 'baja') NOT NULL DEFAULT 'operativo',
  current_km INT NOT NULL DEFAULT 0,
  current_hours DECIMAL(10,1) NOT NULL DEFAULT 0.0,
  fuel_type ENUM('Gasóleo A', 'Gasóleo B', 'Eléctrico', 'Híbrido') NOT NULL DEFAULT 'Gasóleo B',
  acquisition_date DATE NOT NULL,
  image_url MEDIUMTEXT NULL,
  daily_notes TEXT NULL,
  contract_provider VARCHAR(140) NULL,
  contract_start_date DATE NULL,
  contract_end_date DATE NULL,
  contract_rate_eur DECIMAL(10,2) NULL DEFAULT 0.00,
  contract_billing_unit ENUM('dia', 'semana', 'mes', 'hora', 'total') NULL DEFAULT 'mes',
  includes_driver TINYINT(1) NOT NULL DEFAULT 0,
  includes_fuel TINYINT(1) NOT NULL DEFAULT 0,
  includes_repairs TINYINT(1) NOT NULL DEFAULT 0,
  contract_notes TEXT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_fleet_category (category),
  INDEX idx_fleet_plate (license_plate)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Software de Mantenimiento de Flotas (Trabajos Previstos, Reparaciones e Historial)
CREATE TABLE IF NOT EXISTS maintenance_tasks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unit_id INT NOT NULL,
  task_type ENUM('preventivo', 'correctivo', 'averia', 'revision') NOT NULL,
  title VARCHAR(140) NOT NULL,
  description TEXT NOT NULL,
  status ENUM('previsto', 'en_curso', 'completado') NOT NULL DEFAULT 'previsto',
  priority ENUM('baja', 'media', 'alta', 'critica') NOT NULL DEFAULT 'media',
  scheduled_date DATE NOT NULL,
  completed_date DATE NULL,
  odometer_km INT NOT NULL DEFAULT 0,
  engine_hours DECIMAL(10,1) NOT NULL DEFAULT 0.0,
  parts_cost_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  labor_cost_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  workshop_provider VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_maint_unit FOREIGN KEY (unit_id) REFERENCES fleet_units(id) ON DELETE CASCADE,
  INDEX idx_maint_unit (unit_id),
  INDEX idx_maint_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Control de Plazos y Vencimientos (ITV, Seguros, Tarjetas, Revisiones)
CREATE TABLE IF NOT EXISTS compliance_deadlines (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unit_id INT NOT NULL,
  deadline_type ENUM('ITV', 'Seguro', 'Tarjeta Transporte', 'Tacógrafo', 'Revisión Oficial', 'Certificado CE / Industria', 'Otro') NOT NULL,
  reference_number VARCHAR(80) NOT NULL,
  issuer VARCHAR(120) NOT NULL,
  due_date DATE NOT NULL,
  alert_days_before INT NOT NULL DEFAULT 30,
  annual_cost_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  status ENUM('vigente', 'renovado', 'vencido') NOT NULL DEFAULT 'vigente',
  notes VARCHAR(255) NOT NULL DEFAULT '',
  CONSTRAINT fk_deadline_unit FOREIGN KEY (unit_id) REFERENCES fleet_units(id) ON DELETE CASCADE,
  INDEX idx_deadline_due (due_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Registro de Kilómetros, Combustible y Costes de Flota
CREATE TABLE IF NOT EXISTS fuel_mileage_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unit_id INT NOT NULL,
  log_date DATE NOT NULL,
  odometer_km INT NOT NULL DEFAULT 0,
  km_traveled INT NOT NULL DEFAULT 0,
  engine_hours DECIMAL(10,1) NOT NULL DEFAULT 0.0,
  hours_worked DECIMAL(8,1) NOT NULL DEFAULT 0.0,
  fuel_liters DECIMAL(10,2) NOT NULL,
  fuel_price_eur_l DECIMAL(6,3) NOT NULL,
  total_fuel_cost_eur DECIMAL(10,2) NOT NULL,
  other_expense_eur DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  driver_name VARCHAR(100) NOT NULL,
  notes VARCHAR(255) NOT NULL DEFAULT '',
  CONSTRAINT fk_fuel_unit FOREIGN KEY (unit_id) REFERENCES fleet_units(id) ON DELETE CASCADE,
  INDEX idx_fuel_unit_date (unit_id, log_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Personal de Cantera (Roles/Puestos Dinámicos Configurables por Empresa)
CREATE TABLE IF NOT EXISTS workers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_code VARCHAR(32) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  role_type VARCHAR(60) NOT NULL DEFAULT 'planta',
  work_center VARCHAR(100) NOT NULL,
  scheduled_shift VARCHAR(80) NOT NULL,
  daily_contract_hours DECIMAL(4,2) NOT NULL DEFAULT 8.00,
  pin_hash VARCHAR(255) NULL,
  photo_url LONGTEXT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(32) NOT NULL DEFAULT 'activo',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_workers_center (work_center),
  INDEX idx_workers_role (role_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Control de Presencia, Fichajes y Jornadas (Soporta múltiples tramos/puestos en el mismo día)
CREATE TABLE IF NOT EXISTS attendance_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  worker_id INT NOT NULL,
  work_date DATE NOT NULL,
  work_center VARCHAR(100) NOT NULL,
  role_performed VARCHAR(60) NOT NULL DEFAULT 'planta',
  labor VARCHAR(100) NOT NULL DEFAULT '',
  work_zone VARCHAR(120) NOT NULL DEFAULT '',
  used_equipment VARCHAR(255) NOT NULL DEFAULT '',
  used_unit_ids VARCHAR(120) NOT NULL DEFAULT '',
  shift_label VARCHAR(60) NOT NULL,
  clock_in VARCHAR(5) NOT NULL,
  clock_out VARCHAR(5) NULL,
  break_minutes INT NOT NULL DEFAULT 0,
  worked_hours DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  overtime_hours DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  status ENUM('en_jornada', 'completado', 'ausencia', 'incidencia') NOT NULL DEFAULT 'completado',
  notes VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_attendance_worker FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
  INDEX idx_attendance_date (work_date),
  INDEX idx_attendance_worker_center (worker_id, work_center)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Usuarios de Acceso al ERP (Separado de Trabajadores, con Roles de Aplicación)
CREATE TABLE IF NOT EXISTS app_users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(60) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(140) NOT NULL DEFAULT '',
  role VARCHAR(40) NOT NULL DEFAULT 'consulta',
  password_hash VARCHAR(255) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_app_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Configuración Global de Parámetros por Secciones del ERP
CREATE TABLE IF NOT EXISTS erp_settings (
  id INT PRIMARY KEY DEFAULT 1,
  settings_json LONGTEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

