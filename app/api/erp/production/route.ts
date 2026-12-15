import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { createProductionLog, deleteProductionLog, updateProductionLog } from '@/lib/db';
import {
  assertValidEnum,
  sanitizeDateStr,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeText,
} from '@/lib/validation';

export async function POST(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador', 'encargado']);
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para registrar producción.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const stockpile_id = sanitizeInt(body.stockpile_id, 0);
    const batch_code = sanitizeText(body.batch_code, 40);
    const primary_machine = sanitizeText(body.primary_machine, 120);
    const tons_produced = sanitizePositiveNumber(body.tons_produced, 0);

    if (stockpile_id <= 0 || !batch_code || !primary_machine || tons_produced <= 0) {
      return NextResponse.json(
        { error: 'Lote, máquina principal, acopio destino y toneladas producidas (>0) son obligatorios.' },
        { status: 400 },
      );
    }

    const created = await createProductionLog({
      batch_code,
      production_date: sanitizeDateStr(body.production_date),
      shift: assertValidEnum(body.shift, ['Mañana', 'Tarde', 'Noche'], 'Mañana'),
      stockpile_id,
      primary_machine,
      tons_produced,
      operating_hours: Math.max(0.5, sanitizePositiveNumber(body.operating_hours, 8)),
      energy_cost_eur: sanitizePositiveNumber(body.energy_cost_eur, 0),
      blasting_cost_eur: sanitizePositiveNumber(body.blasting_cost_eur, 0),
      wear_parts_cost_eur: sanitizePositiveNumber(body.wear_parts_cost_eur, 0),
      labor_cost_eur: sanitizePositiveNumber(body.labor_cost_eur, 0),
      maintenance_alloc_eur: sanitizePositiveNumber(body.maintenance_alloc_eur, 0),
      notes: sanitizeText(body.notes, 255),
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating production log:', error);
    return NextResponse.json({ error: 'No se pudo registrar el parte de producción.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Solo el administrador puede editar partes de producción y maquinaria.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de parte inválido.' }, { status: 400 });
    }

    const updated = await updateProductionLog(id, {
      batch_code: body.batch_code !== undefined ? sanitizeText(body.batch_code, 40) : undefined,
      production_date:
        body.production_date !== undefined ? sanitizeDateStr(body.production_date) : undefined,
      shift:
        body.shift !== undefined
          ? assertValidEnum(body.shift, ['Mañana', 'Tarde', 'Noche'] as const, 'Mañana')
          : undefined,
      stockpile_id:
        body.stockpile_id !== undefined ? Math.max(1, sanitizeInt(body.stockpile_id, 1)) : undefined,
      primary_machine:
        body.primary_machine !== undefined ? sanitizeText(body.primary_machine, 120) : undefined,
      tons_produced:
        body.tons_produced !== undefined
          ? sanitizePositiveNumber(body.tons_produced, 0)
          : undefined,
      operating_hours:
        body.operating_hours !== undefined
          ? Math.max(0.5, sanitizePositiveNumber(body.operating_hours, 8))
          : undefined,
      energy_cost_eur:
        body.energy_cost_eur !== undefined
          ? sanitizePositiveNumber(body.energy_cost_eur, 0)
          : undefined,
      blasting_cost_eur:
        body.blasting_cost_eur !== undefined
          ? sanitizePositiveNumber(body.blasting_cost_eur, 0)
          : undefined,
      wear_parts_cost_eur:
        body.wear_parts_cost_eur !== undefined
          ? sanitizePositiveNumber(body.wear_parts_cost_eur, 0)
          : undefined,
      labor_cost_eur:
        body.labor_cost_eur !== undefined
          ? sanitizePositiveNumber(body.labor_cost_eur, 0)
          : undefined,
      maintenance_alloc_eur:
        body.maintenance_alloc_eur !== undefined
          ? sanitizePositiveNumber(body.maintenance_alloc_eur, 0)
          : undefined,
      notes: body.notes !== undefined ? sanitizeText(body.notes, 255) : undefined,
    });

    return NextResponse.json(updated);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'No se pudo editar el parte de producción.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Solo el administrador puede eliminar partes de producción.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de parte inválido.' }, { status: 400 });
    }
    await deleteProductionLog(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting production log:', error);
    return NextResponse.json({ error: 'No se pudo eliminar el parte.' }, { status: 500 });
  }
}
