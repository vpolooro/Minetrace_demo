import { NextRequest, NextResponse } from 'next/server';
import { authorizeAnyErpModule, authorizeErpModule } from '@/lib/auth-rbac';
import { createFleetUnit, deleteFleetUnit, updateFleetUnit } from '@/lib/db';
import {
  assertValidEnum,
  sanitizeDateStr,
  sanitizeImageUrl,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeText,
} from '@/lib/validation';

const DEFAULT_IMG_BY_CATEGORY = {
  coche: '/images/fleet/site_suv.jpg',
  furgoneta: '/images/fleet/service_van.jpg',
  camion: '/images/fleet/dump_truck.jpg',
  maquina: '/images/fleet/excavator.jpg',
  alquiler: '/images/fleet/dump_truck.jpg',
  contrata: '/images/fleet/excavator.jpg',
} as const;

const FLEET_CATEGORIES = [
  'coche',
  'furgoneta',
  'camion',
  'maquina',
  'alquiler',
  'contrata',
] as const;

const CONTRACT_BILLING_UNITS = ['dia', 'semana', 'mes', 'hora', 'total'] as const;

function sanitizeOptionalDate(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  return '';
}

export async function POST(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'administracion', action: 'create' },
    { moduleId: 'flota', action: 'create' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para dar de alta vehículos o máquinas.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const internal_code = sanitizeText(body.internal_code, 32).toUpperCase();
    const brand_model = sanitizeText(body.brand_model, 120);
    const license_plate = sanitizeText(body.license_plate, 32).toUpperCase();
    const vin_chassis = sanitizeText(body.vin_chassis, 64).toUpperCase();
    const category = assertValidEnum(body.category, FLEET_CATEGORIES, 'camion');

    if (!internal_code || !brand_model || !license_plate || !vin_chassis) {
      return NextResponse.json(
        { error: 'Código interno, marca/modelo, matrícula y bastidor (VIN) son obligatorios.' },
        { status: 400 },
      );
    }

    const isContractCategory = category === 'alquiler' || category === 'contrata';
    const sanitizedImg = sanitizeImageUrl(body.image_url);
    const created = await createFleetUnit({
      internal_code,
      category,
      brand_model,
      license_plate,
      vin_chassis,
      year: Math.max(1980, Math.min(2035, sanitizeInt(body.year, 2024))),
      assigned_driver: sanitizeText(body.assigned_driver, 100) || 'Sin asignar',
      quarry_zone: sanitizeText(body.quarry_zone, 100) || 'Base Cantera',
      status: assertValidEnum(
        body.status,
        ['operativo', 'mantenimiento', 'averia', 'baja'],
        'operativo',
      ),
      current_km: sanitizeInt(body.current_km, 0),
      current_hours: sanitizePositiveNumber(body.current_hours, 0),
      fuel_type: assertValidEnum(
        body.fuel_type,
        ['Gasóleo A', 'Gasóleo B', 'Eléctrico', 'Híbrido'],
        'Gasóleo B',
      ),
      acquisition_date: sanitizeDateStr(body.acquisition_date),
      image_url: sanitizedImg || DEFAULT_IMG_BY_CATEGORY[category],
      daily_notes: sanitizeText(body.daily_notes, 1000),
      ...(isContractCategory
        ? {
            contract_provider: sanitizeText(body.contract_provider, 140),
            contract_start_date: sanitizeOptionalDate(body.contract_start_date),
            contract_end_date: sanitizeOptionalDate(body.contract_end_date),
            contract_rate_eur: sanitizePositiveNumber(body.contract_rate_eur, 0),
            contract_billing_unit: assertValidEnum(
              body.contract_billing_unit,
              CONTRACT_BILLING_UNITS,
              category === 'contrata' ? 'hora' : 'mes',
            ),
            includes_driver: category === 'contrata' ? Boolean(body.includes_driver) : false,
            includes_fuel: category === 'contrata' ? Boolean(body.includes_fuel) : false,
            includes_repairs: Boolean(body.includes_repairs),
            contract_notes: sanitizeText(body.contract_notes, 1000),
          }
        : {}),
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating fleet unit:', error);
    return NextResponse.json({ error: 'No se pudo dar de alta la unidad.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'flota', action: 'modify' },
    { moduleId: 'administracion', action: 'modify' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para modificar la ficha de flota.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de unidad inválido.' }, { status: 400 });
    }

    const patch: Record<string, unknown> = {};
    if (session.role === 'administrador') {
      if (body.internal_code !== undefined) {
        patch.internal_code = sanitizeText(body.internal_code, 32).toUpperCase();
      }
      if (body.category !== undefined) {
        patch.category = assertValidEnum(body.category, FLEET_CATEGORIES, 'camion');
      }
      if (body.brand_model !== undefined) {
        patch.brand_model = sanitizeText(body.brand_model, 120);
      }
      if (body.license_plate !== undefined) {
        patch.license_plate = sanitizeText(body.license_plate, 32).toUpperCase();
      }
      if (body.vin_chassis !== undefined) {
        patch.vin_chassis = sanitizeText(body.vin_chassis, 64).toUpperCase();
      }
      if (body.year !== undefined) {
        patch.year = Math.max(1980, Math.min(2035, sanitizeInt(body.year, 2024)));
      }
      if (body.fuel_type !== undefined) {
        patch.fuel_type = assertValidEnum(
          body.fuel_type,
          ['Gasóleo A', 'Gasóleo B', 'Eléctrico', 'Híbrido'],
          'Gasóleo B',
        );
      }
      if (body.acquisition_date !== undefined) {
        patch.acquisition_date = sanitizeDateStr(body.acquisition_date);
      }
    }

    if (body.assigned_driver !== undefined) patch.assigned_driver = sanitizeText(body.assigned_driver, 100);
    if (body.quarry_zone !== undefined) patch.quarry_zone = sanitizeText(body.quarry_zone, 100);
    if (body.status !== undefined) {
      patch.status = assertValidEnum(
        body.status,
        ['operativo', 'mantenimiento', 'averia', 'baja'],
        'operativo',
      );
    }
    if (body.current_km !== undefined) patch.current_km = sanitizeInt(body.current_km, 0);
    if (body.current_hours !== undefined) patch.current_hours = sanitizePositiveNumber(body.current_hours, 0);
    if (body.daily_notes !== undefined) patch.daily_notes = sanitizeText(body.daily_notes, 1000);
    if (body.image_url !== undefined) {
      const safe = sanitizeImageUrl(body.image_url);
      if (safe) patch.image_url = safe;
    }
    if (body.contract_provider !== undefined) {
      patch.contract_provider = sanitizeText(body.contract_provider, 140);
    }
    if (body.contract_start_date !== undefined) {
      patch.contract_start_date = sanitizeOptionalDate(body.contract_start_date);
    }
    if (body.contract_end_date !== undefined) {
      patch.contract_end_date = sanitizeOptionalDate(body.contract_end_date);
    }
    if (body.contract_rate_eur !== undefined) {
      patch.contract_rate_eur = sanitizePositiveNumber(body.contract_rate_eur, 0);
    }
    if (body.contract_billing_unit !== undefined) {
      patch.contract_billing_unit = assertValidEnum(
        body.contract_billing_unit,
        CONTRACT_BILLING_UNITS,
        'mes',
      );
    }
    if (body.includes_driver !== undefined) patch.includes_driver = Boolean(body.includes_driver);
    if (body.includes_fuel !== undefined) patch.includes_fuel = Boolean(body.includes_fuel);
    if (body.includes_repairs !== undefined) patch.includes_repairs = Boolean(body.includes_repairs);
    if (body.contract_notes !== undefined) {
      patch.contract_notes = sanitizeText(body.contract_notes, 1000);
    }

    const updated = await updateFleetUnit(id, patch);
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating fleet unit:', error);
    return NextResponse.json({ error: 'No se pudo actualizar la ficha.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await authorizeErpModule(req, 'administracion', 'modify');
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para eliminar unidades de flota.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de unidad inválido.' }, { status: 400 });
    }
    await deleteFleetUnit(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting fleet unit:', error);
    return NextResponse.json({ error: 'No se pudo eliminar la unidad.' }, { status: 500 });
  }
}
