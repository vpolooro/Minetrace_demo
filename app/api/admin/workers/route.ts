import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { createWorker, deleteWorker, updateWorker } from '@/lib/db';
import {
  sanitizeImageUrl,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeRoleCode,
  sanitizeText,
} from '@/lib/validation';

export async function POST(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const employee_code = sanitizeText(body.employee_code, 32).toUpperCase();
    const full_name = sanitizeText(body.full_name, 120);
    const work_center = sanitizeText(body.work_center, 100);
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
    const status = ['activo', 'baja', 'baja_enfermedad', 'vacaciones'].includes(body.status)
      ? body.status
      : body.active === false
        ? 'baja'
        : 'activo';

    if (!employee_code || !full_name || !work_center) {
      return NextResponse.json(
        { error: 'Código de empleado, nombre completo y centro son obligatorios.' },
        { status: 400 },
      );
    }
    if (pin && pin.length < 4) {
      return NextResponse.json(
        { error: 'El PIN del trabajador debe tener al menos 4 caracteres.' },
        { status: 400 },
      );
    }

    const created = await createWorker({
      employee_code,
      full_name,
      role_type: sanitizeRoleCode(body.role_type, 'planta'),
      work_center,
      scheduled_shift: sanitizeText(body.scheduled_shift, 80) || '07:00 - 15:00',
      daily_contract_hours: Math.min(
        16,
        Math.max(1, sanitizePositiveNumber(body.daily_contract_hours, 8)),
      ),
      photo_url: sanitizeImageUrl(body.photo_url),
      active: status === 'activo',
      status,
      pin: pin || undefined,
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'No se pudo dar de alta al trabajador.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de trabajador inválido.' }, { status: 400 });
    }
    const newPin = typeof body.new_pin === 'string' ? body.new_pin.trim() : '';
    if (newPin && newPin.length < 4) {
      return NextResponse.json(
        { error: 'El PIN debe tener al menos 4 caracteres.' },
        { status: 400 },
      );
    }

    const status = ['activo', 'baja', 'baja_enfermedad', 'vacaciones'].includes(body.status)
      ? body.status
      : undefined;

    const updated = await updateWorker(id, {
      employee_code:
        body.employee_code !== undefined && sanitizeText(body.employee_code, 32)
          ? sanitizeText(body.employee_code, 32).toUpperCase()
          : undefined,
      full_name: body.full_name !== undefined ? sanitizeText(body.full_name, 120) : undefined,
      role_type:
        body.role_type !== undefined
          ? sanitizeRoleCode(body.role_type, 'planta')
          : undefined,
      work_center:
        body.work_center !== undefined ? sanitizeText(body.work_center, 100) : undefined,
      scheduled_shift:
        body.scheduled_shift !== undefined
          ? sanitizeText(body.scheduled_shift, 80)
          : undefined,
      daily_contract_hours:
        body.daily_contract_hours !== undefined
          ? Math.min(16, Math.max(1, sanitizePositiveNumber(body.daily_contract_hours, 8)))
          : undefined,
      photo_url:
        body.photo_url !== undefined ? sanitizeImageUrl(body.photo_url) : undefined,
      status,
      active: status !== undefined ? status === 'activo' : typeof body.active === 'boolean' ? body.active : undefined,
      new_pin: newPin || undefined,
      clear_pin: body.clear_pin === true,
    });

    return NextResponse.json(updated);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'No se pudo actualizar el trabajador.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Solo el administrador puede eliminar trabajadores.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de trabajador inválido.' }, { status: 400 });
    }
    await deleteWorker(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting worker:', error);
    return NextResponse.json({ error: 'No se pudo eliminar el trabajador.' }, { status: 500 });
  }
}
