import { NextRequest, NextResponse } from 'next/server';
import { authorizeAnyErpModule, authorizeErpModule } from '@/lib/auth-rbac';
import {
  createFuelMileageLog,
  deleteFuelMileageLog,
  updateFuelMileageLog,
} from '@/lib/db';
import {
  sanitizeDateStr,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeText,
} from '@/lib/validation';

export async function POST(req: NextRequest) {
  const session = await authorizeErpModule(req, 'flota', 'create');
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para registrar repostajes.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const unit_id = sanitizeInt(body.unit_id, 0);
    const fuel_liters = sanitizePositiveNumber(body.fuel_liters, 0);
    const fuel_price_eur_l = sanitizePositiveNumber(body.fuel_price_eur_l, 0);
    const driver_name = sanitizeText(body.driver_name, 100);

    if (unit_id <= 0 || fuel_liters <= 0 || !driver_name) {
      return NextResponse.json(
        { error: 'Unidad, litros (>0) y conductor/operador son obligatorios.' },
        { status: 400 },
      );
    }

    const total_fuel_cost_eur =
      Math.round(fuel_liters * fuel_price_eur_l * 100) / 100;

    const created = await createFuelMileageLog({
      unit_id,
      log_date: sanitizeDateStr(body.log_date),
      odometer_km: sanitizeInt(body.odometer_km, 0),
      km_traveled: sanitizeInt(body.km_traveled, 0),
      engine_hours: sanitizePositiveNumber(body.engine_hours, 0),
      hours_worked: sanitizePositiveNumber(body.hours_worked, 0),
      fuel_liters,
      fuel_price_eur_l,
      total_fuel_cost_eur,
      other_expense_eur: sanitizePositiveNumber(body.other_expense_eur, 0),
      driver_name,
      notes: sanitizeText(body.notes, 255),
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating fuel log:', error);
    return NextResponse.json({ error: 'No se pudo registrar el repostaje.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'flota', action: 'modify' },
    { moduleId: 'administracion', action: 'modify' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para modificar registros de combustible.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de repostaje inválido.' }, { status: 400 });
    }

    const updated = await updateFuelMileageLog(id, {
      unit_id: body.unit_id !== undefined ? Math.max(1, sanitizeInt(body.unit_id, 1)) : undefined,
      log_date: body.log_date !== undefined ? sanitizeDateStr(body.log_date) : undefined,
      odometer_km: body.odometer_km !== undefined ? sanitizeInt(body.odometer_km, 0) : undefined,
      km_traveled: body.km_traveled !== undefined ? sanitizeInt(body.km_traveled, 0) : undefined,
      engine_hours:
        body.engine_hours !== undefined ? sanitizePositiveNumber(body.engine_hours, 0) : undefined,
      hours_worked:
        body.hours_worked !== undefined ? sanitizePositiveNumber(body.hours_worked, 0) : undefined,
      fuel_liters:
        body.fuel_liters !== undefined ? sanitizePositiveNumber(body.fuel_liters, 0) : undefined,
      fuel_price_eur_l:
        body.fuel_price_eur_l !== undefined
          ? sanitizePositiveNumber(body.fuel_price_eur_l, 0)
          : undefined,
      other_expense_eur:
        body.other_expense_eur !== undefined
          ? sanitizePositiveNumber(body.other_expense_eur, 0)
          : undefined,
      driver_name:
        body.driver_name !== undefined ? sanitizeText(body.driver_name, 100) : undefined,
      notes: body.notes !== undefined ? sanitizeText(body.notes, 255) : undefined,
    });

    return NextResponse.json(updated);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'No se pudo editar el repostaje.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await authorizeErpModule(req, 'administracion', 'modify');
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para eliminar registros de repostaje.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }
    await deleteFuelMileageLog(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting fuel log:', error);
    return NextResponse.json({ error: 'No se pudo eliminar el repostaje.' }, { status: 500 });
  }
}
