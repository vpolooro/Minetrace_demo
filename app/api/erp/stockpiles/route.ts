import { NextRequest, NextResponse } from 'next/server';
import { authorizeAnyErpModule, authorizeErpModule } from '@/lib/auth-rbac';
import { createStockpile, deleteStockpile, updateStockpile } from '@/lib/db';
import { sanitizeInt, sanitizePositiveNumber, sanitizeText } from '@/lib/validation';

export async function POST(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'administracion', action: 'create' },
    { moduleId: 'inventario', action: 'create' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para crear acopios.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const code = sanitizeText(body.code, 32).toUpperCase();
    const material_name = sanitizeText(body.material_name, 120);
    const granulometry = sanitizeText(body.granulometry, 40);
    const zone_location = sanitizeText(body.zone_location, 100);

    if (!code || !material_name || !zone_location) {
      return NextResponse.json(
        { error: 'Código, material y zona de acopio son obligatorios.' },
        { status: 400 },
      );
    }

    const density = Math.round(
      Math.min(5, Math.max(0.2, sanitizePositiveNumber(body.density_t_m3, 1.6))) * 1000,
    ) / 1000;
    const hasM3 =
      body.current_m3 !== undefined && body.current_m3 !== null && body.current_m3 !== '';
    let currentM3: number;
    let currentTons: number;

    if (hasM3) {
      currentM3 = Math.round(sanitizePositiveNumber(body.current_m3, 0) * 100) / 100;
      currentTons = Math.round(currentM3 * density * 100) / 100;
    } else {
      currentTons = Math.round(sanitizePositiveNumber(body.current_tons, 0) * 100) / 100;
      currentM3 = Math.round((currentTons / density) * 100) / 100;
    }

    const created = await createStockpile({
      code,
      material_name,
      granulometry: granulometry || 'Estándar',
      zone_location,
      current_tons: currentTons,
      density_t_m3: density,
      current_m3: currentM3,
      max_capacity_tons: Math.max(100, sanitizePositiveNumber(body.max_capacity_tons, 10000)),
      min_alert_tons: sanitizePositiveNumber(body.min_alert_tons, 1000),
      unit_price_eur: sanitizePositiveNumber(body.unit_price_eur, 10),
      unit_cost_eur: sanitizePositiveNumber(body.unit_cost_eur, 5),
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating stockpile:', error);
    return NextResponse.json({ error: 'No se pudo crear el acopio.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'inventario', action: 'modify' },
    { moduleId: 'administracion', action: 'modify' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para modificar parámetros del acopio.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de acopio inválido.' }, { status: 400 });
    }

    const densityPatch =
      body.density_t_m3 !== undefined
        ? Math.round(
            Math.min(5, Math.max(0.2, sanitizePositiveNumber(body.density_t_m3, 1.6))) * 1000,
          ) / 1000
        : undefined;
    const tonsPatch =
      body.current_tons !== undefined ? sanitizePositiveNumber(body.current_tons, 0) : undefined;
    const m3Patch =
      body.current_m3 !== undefined ? sanitizePositiveNumber(body.current_m3, 0) : undefined;

    const updated = await updateStockpile(id, {
      code: body.code !== undefined ? sanitizeText(body.code, 32).toUpperCase() : undefined,
      material_name:
        body.material_name !== undefined ? sanitizeText(body.material_name, 120) : undefined,
      granulometry:
        body.granulometry !== undefined ? sanitizeText(body.granulometry, 40) : undefined,
      zone_location:
        body.zone_location !== undefined ? sanitizeText(body.zone_location, 100) : undefined,
      current_tons: tonsPatch,
      density_t_m3: densityPatch,
      current_m3: m3Patch,
      max_capacity_tons:
        body.max_capacity_tons !== undefined
          ? Math.max(100, sanitizePositiveNumber(body.max_capacity_tons, 10000))
          : undefined,
      min_alert_tons:
        body.min_alert_tons !== undefined
          ? sanitizePositiveNumber(body.min_alert_tons, 0)
          : undefined,
      unit_price_eur:
        body.unit_price_eur !== undefined
          ? sanitizePositiveNumber(body.unit_price_eur, 0)
          : undefined,
      unit_cost_eur:
        body.unit_cost_eur !== undefined
          ? sanitizePositiveNumber(body.unit_cost_eur, 0)
          : undefined,
    });

    return NextResponse.json(updated);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'No se pudo actualizar el acopio.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await authorizeErpModule(req, 'administracion', 'modify');
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para eliminar acopios.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de acopio inválido.' }, { status: 400 });
    }
    await deleteStockpile(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting stockpile:', error);
    return NextResponse.json({ error: 'No se pudo eliminar el acopio.' }, { status: 500 });
  }
}
