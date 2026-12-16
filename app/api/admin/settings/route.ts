import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { getErpSettings, updateErpSettings } from '@/lib/db';
import {
  assertValidEnum,
  sanitizeImageUrl,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeRoleCode,
  sanitizeText,
} from '@/lib/validation';
import { DEFAULT_APP_LOGO_URL, DEFAULT_APP_NAME } from '@/lib/brand';
import { DEFAULT_ERP_SETTINGS } from '@/lib/seed-data';
import { sanitizeRolePermissions, sanitizeUserPermissions } from '@/lib/permissions';
import type { ErpSettings, SmtpEncryption, WorkerRoleConfig } from '@/lib/types';

function sanitizeStringArray(raw: unknown, maxLen = 100): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => sanitizeText(item, maxLen))
    .filter(Boolean)
    .slice(0, 30);
}

function sanitizeWorkerRoles(raw: unknown): WorkerRoleConfig[] {
  if (!Array.isArray(raw)) return DEFAULT_ERP_SETTINGS.general.worker_roles;
  const seen = new Set<string>();
  const cleaned: WorkerRoleConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<WorkerRoleConfig>;
    const label = sanitizeText(obj.label, 80);
    if (!label) continue;
    const code = sanitizeRoleCode(obj.code || label, 'puesto');
    if (seen.has(code)) continue;
    seen.add(code);
    cleaned.push({
      code,
      label,
      description: sanitizeText(obj.description, 160),
      active: obj.active !== false,
    });
    if (cleaned.length >= 24) break;
  }
  if (cleaned.length === 0) return DEFAULT_ERP_SETTINGS.general.worker_roles;
  if (!cleaned.some((r) => r.active)) {
    cleaned[0].active = true;
  }
  return cleaned;
}

export async function PUT(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Solo el administrador puede modificar los parámetros del sistema.' },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json()) as Partial<ErpSettings>;
    const invMinPct = Math.min(
      90,
      Math.max(
        5,
        sanitizeInt(
          body.inventory?.default_min_alert_pct ?? body.machinery?.default_min_alert_pct,
          25,
        ),
      ),
    );

    const existingSettings = await getErpSettings();

    const clean: ErpSettings = {
      general: {
        company_name: sanitizeText(body.general?.company_name, 140) || DEFAULT_APP_NAME,
        company_logo_url: sanitizeImageUrl(body.general?.company_logo_url),
        quarry_cif: sanitizeText(body.general?.quarry_cif, 32).toUpperCase(),
        address: sanitizeText(body.general?.address, 180),
        phone: sanitizeText(body.general?.phone, 40),
        email: sanitizeText(body.general?.email, 140),
        website: sanitizeText(body.general?.website, 140),
        work_centers: sanitizeStringArray(body.general?.work_centers, 100),
        work_zones: sanitizeStringArray(body.general?.work_zones, 120),
        worker_roles: sanitizeWorkerRoles(body.general?.worker_roles),
        worker_labores: sanitizeStringArray(
          body.general?.worker_labores ?? DEFAULT_ERP_SETTINGS.general.worker_labores,
          100,
        ),
        work_center_maps: existingSettings.general.work_center_maps ?? [],
      },
      app_config: {
        app_name: sanitizeText(body.app_config?.app_name, 80) || DEFAULT_APP_NAME,
        logo_url: sanitizeImageUrl(body.app_config?.logo_url) || DEFAULT_APP_LOGO_URL,
        sql: {
          host: sanitizeText(body.app_config?.sql?.host, 180) || '192.168.30.100',
          port: Math.max(1, Math.min(65535, sanitizeInt(body.app_config?.sql?.port, 3306))),
          database: sanitizeText(body.app_config?.sql?.database, 120) || 'minetracesql',
          user: sanitizeText(body.app_config?.sql?.user, 120) || 'root',
          use_ssl: Boolean(body.app_config?.sql?.use_ssl),
          auto_sync: body.app_config?.sql?.auto_sync !== false,
        },
        smtp: {
          enabled: Boolean(body.app_config?.smtp?.enabled),
          host: sanitizeText(body.app_config?.smtp?.host, 180),
          port: Math.max(1, Math.min(65535, sanitizeInt(body.app_config?.smtp?.port, 587))),
          encryption: assertValidEnum<SmtpEncryption>(
            body.app_config?.smtp?.encryption,
            ['tls', 'ssl', 'none'] as const,
            'tls',
          ),
          user: sanitizeText(body.app_config?.smtp?.user, 140),
          from_name: sanitizeText(body.app_config?.smtp?.from_name, 120) || 'MINETRACE ERP',
          from_email: sanitizeText(body.app_config?.smtp?.from_email, 140),
          alerts_recipient_email: sanitizeText(
            body.app_config?.smtp?.alerts_recipient_email,
            140,
          ),
        },
      },
      inventory: {
        default_min_alert_pct: invMinPct,
        default_capacity_tons: Math.max(
          100,
          sanitizeInt(body.inventory?.default_capacity_tons, 15000),
        ),
        require_reference_doc: Boolean(body.inventory?.require_reference_doc),
        material_categories: sanitizeStringArray(body.inventory?.material_categories, 100),
        stockpile_zones: sanitizeStringArray(
          body.inventory?.stockpile_zones ??
            existingSettings.inventory.stockpile_zones ??
            DEFAULT_ERP_SETTINGS.inventory.stockpile_zones,
          120,
        ),
        stockpile_zone_maps: existingSettings.inventory.stockpile_zone_maps ?? [],
      },
      machinery: {
        target_cost_per_ton_eur: sanitizePositiveNumber(
          body.machinery?.target_cost_per_ton_eur,
          6.2,
        ),
        default_min_alert_pct: invMinPct,
        plant_equipment_presets: sanitizeStringArray(
          body.machinery?.plant_equipment_presets,
          120,
        ),
        default_shifts: sanitizeStringArray(body.machinery?.default_shifts, 80),
      },
      fleet: {
        default_alert_days_before: Math.max(
          1,
          Math.min(180, sanitizeInt(body.fleet?.default_alert_days_before, 30)),
        ),
        preventive_interval_hours: Math.max(
          50,
          sanitizeInt(body.fleet?.preventive_interval_hours, 500),
        ),
        preventive_interval_km: Math.max(
          1000,
          sanitizeInt(body.fleet?.preventive_interval_km, 25000),
        ),
        default_fuel_price_b: sanitizePositiveNumber(
          body.fleet?.default_fuel_price_b,
          1.14,
        ),
        default_fuel_price_a: sanitizePositiveNumber(
          body.fleet?.default_fuel_price_a,
          1.46,
        ),
      },
      presence: {
        default_daily_hours: Math.max(
          1,
          Math.min(16, sanitizePositiveNumber(body.presence?.default_daily_hours, 8)),
        ),
        default_break_minutes: Math.min(
          240,
          sanitizeInt(body.presence?.default_break_minutes, 30),
        ),
        allow_worker_manual_hours: Boolean(body.presence?.allow_worker_manual_hours),
        require_zone_and_equipment: Boolean(body.presence?.require_zone_and_equipment),
      },
      role_permissions:
        body.role_permissions !== undefined
          ? sanitizeRolePermissions(body.role_permissions)
          : sanitizeRolePermissions(existingSettings.role_permissions),
      user_permissions:
        body.user_permissions !== undefined
          ? sanitizeUserPermissions(body.user_permissions, body.role_permissions ?? existingSettings.role_permissions)
          : sanitizeUserPermissions(existingSettings.user_permissions, existingSettings.role_permissions),
    };

    const updated = await updateErpSettings(clean);
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating ERP settings:', error);
    return NextResponse.json(
      { error: 'No se pudieron guardar los parámetros de configuración.' },
      { status: 500 },
    );
  }
}
