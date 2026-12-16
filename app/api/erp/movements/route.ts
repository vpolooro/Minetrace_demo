import { NextRequest, NextResponse } from 'next/server';
import { authorizeErpModule } from '@/lib/auth-rbac';
import { createStockMovement } from '@/lib/db';
import {
  assertValidEnum,
  sanitizeDateStr,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeText,
} from '@/lib/validation';

export async function POST(req: NextRequest) {
  const session = await authorizeErpModule(req, 'inventario', 'create');
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para registrar movimientos de acopio.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const stockpile_id = sanitizeInt(body.stockpile_id, 0);
    const volume_m3 =
      body.volume_m3 !== undefined && body.volume_m3 !== null && body.volume_m3 !== ''
        ? sanitizePositiveNumber(body.volume_m3, 0)
        : 0;
    const tons = sanitizePositiveNumber(body.tons, 0);
    const reference_doc = sanitizeText(body.reference_doc, 80);
    const destination_or_source = sanitizeText(body.destination_or_source, 140);

    if (
      stockpile_id <= 0 ||
      (volume_m3 <= 0 && tons <= 0) ||
      !reference_doc ||
      !destination_or_source
    ) {
      return NextResponse.json(
        {
          error:
            'Acopio, volumen en m³ (o toneladas > 0), documento de referencia y origen/destino son obligatorios.',
        },
        { status: 400 },
      );
    }

    const created = await createStockMovement({
      stockpile_id,
      movement_type: assertValidEnum(body.movement_type, ['entrada', 'salida', 'ajuste'], 'salida'),
      tons,
      volume_m3: volume_m3 > 0 ? volume_m3 : undefined,
      reference_doc,
      destination_or_source,
      movement_date: sanitizeDateStr(body.movement_date),
      notes: sanitizeText(body.notes, 255),
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating stock movement:', error);
    return NextResponse.json({ error: 'No se pudo registrar el movimiento.' }, { status: 500 });
  }
}
