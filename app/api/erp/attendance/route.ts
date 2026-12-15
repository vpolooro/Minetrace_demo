import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import {
  clockOutAttendanceLog,
  createAttendanceLog,
  deleteAttendanceLog,
  updateAttendanceLog,
} from '@/lib/db';
import {
  assertValidEnum,
  sanitizeDateStr,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeRoleCode,
  sanitizeText,
  sanitizeTimeHHMM,
} from '@/lib/validation';

function sanitizeUnitIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => sanitizeInt(x, 0))
    .filter((n) => n > 0)
    .slice(0, 12);
}

export async function POST(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador', 'encargado']);
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para registrar fichajes desde supervisión.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const worker_id = sanitizeInt(body.worker_id, 0);
    const work_center = sanitizeText(body.work_center, 100);
    if (worker_id <= 0 || !work_center) {
      return NextResponse.json(
        { error: 'Trabajador y centro de trabajo son obligatorios.' },
        { status: 400 },
      );
    }

    const status = assertValidEnum(
      body.status,
      ['en_jornada', 'completado', 'ausencia', 'incidencia'],
      'completado',
    );
    const clock_in = sanitizeTimeHHMM(body.clock_in, '07:00');
    const clock_out =
      status === 'en_jornada' || status === 'ausencia' || !body.clock_out
        ? null
        : sanitizeTimeHHMM(body.clock_out, '15:30');

    const manualHoursRaw = body.manual_worked_hours;
    const manual_worked_hours =
      manualHoursRaw !== undefined && manualHoursRaw !== null && manualHoursRaw !== ''
        ? Math.min(24, sanitizePositiveNumber(manualHoursRaw, 0))
        : null;

    const created = await createAttendanceLog({
      worker_id,
      work_date: sanitizeDateStr(body.work_date),
      work_center,
      role_performed: sanitizeRoleCode(body.role_performed, 'planta'),
      work_zone: sanitizeText(body.work_zone, 120) || work_center,
      used_equipment: sanitizeText(body.used_equipment, 255),
      used_unit_ids: sanitizeUnitIds(body.used_unit_ids),
      shift_label: sanitizeText(body.shift_label, 60) || 'Mañana (07:00-15:00)',
      clock_in,
      clock_out,
      break_minutes: Math.min(240, sanitizeInt(body.break_minutes, 30)),
      status: clock_out === null && status === 'completado' ? 'en_jornada' : status,
      notes: sanitizeText(body.notes, 255),
      manual_worked_hours,
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating attendance log:', error);
    return NextResponse.json(
      { error: 'No se pudo registrar el fichaje.' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador', 'encargado']);
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para actualizar fichajes desde supervisión.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de fichaje inválido.' }, { status: 400 });
    }

    if (body.full_edit === true) {
      if (session.role !== 'administrador') {
        return NextResponse.json(
          { error: 'Solo el administrador puede editar todos los parámetros de un fichaje.' },
          { status: 403 },
        );
      }
      const nextStatus =
        body.status !== undefined
          ? assertValidEnum(
              body.status,
              ['en_jornada', 'completado', 'ausencia', 'incidencia'] as const,
              'completado',
            )
          : undefined;
      const manualHoursRaw = body.manual_worked_hours;
      const manual_worked_hours =
        manualHoursRaw !== undefined && manualHoursRaw !== null && manualHoursRaw !== ''
          ? Math.min(24, sanitizePositiveNumber(manualHoursRaw, 0))
          : null;

      const updated = await updateAttendanceLog(id, {
        worker_id:
          body.worker_id !== undefined ? Math.max(1, sanitizeInt(body.worker_id, 1)) : undefined,
        work_date: body.work_date !== undefined ? sanitizeDateStr(body.work_date) : undefined,
        work_center:
          body.work_center !== undefined ? sanitizeText(body.work_center, 100) : undefined,
        role_performed:
          body.role_performed !== undefined
            ? sanitizeRoleCode(body.role_performed, 'planta')
            : undefined,
        work_zone: body.work_zone !== undefined ? sanitizeText(body.work_zone, 120) : undefined,
        used_equipment:
          body.used_equipment !== undefined ? sanitizeText(body.used_equipment, 255) : undefined,
        used_unit_ids:
          body.used_unit_ids !== undefined ? sanitizeUnitIds(body.used_unit_ids) : undefined,
        shift_label:
          body.shift_label !== undefined ? sanitizeText(body.shift_label, 60) : undefined,
        clock_in:
          body.clock_in !== undefined ? sanitizeTimeHHMM(body.clock_in, '07:00') : undefined,
        clock_out:
          body.clock_out !== undefined
            ? body.clock_out
              ? sanitizeTimeHHMM(body.clock_out, '15:30')
              : null
            : undefined,
        break_minutes:
          body.break_minutes !== undefined
            ? Math.min(240, sanitizeInt(body.break_minutes, 30))
            : undefined,
        status: nextStatus,
        notes: body.notes !== undefined ? sanitizeText(body.notes, 255) : undefined,
        manual_worked_hours,
      });
      return NextResponse.json(updated);
    }

    const clockOut = sanitizeTimeHHMM(body.clock_out, '15:30');
    const breakMinutes = Math.min(240, sanitizeInt(body.break_minutes, 30));
    const notes = body.notes !== undefined ? sanitizeText(body.notes, 255) : undefined;
    const usedEquipment =
      body.used_equipment !== undefined ? sanitizeText(body.used_equipment, 255) : undefined;
    const usedUnitIds =
      body.used_unit_ids !== undefined ? sanitizeUnitIds(body.used_unit_ids) : undefined;

    const updated = await clockOutAttendanceLog(
      id,
      clockOut,
      breakMinutes,
      notes,
      usedEquipment,
      usedUnitIds,
    );
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating attendance shift:', error);
    return NextResponse.json(
      { error: 'No se pudo actualizar el fichaje.' },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Solo el administrador puede eliminar registros de fichaje.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de fichaje inválido.' }, { status: 400 });
    }
    await deleteAttendanceLog(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting attendance log:', error);
    return NextResponse.json({ error: 'No se pudo eliminar el fichaje.' }, { status: 500 });
  }
}
