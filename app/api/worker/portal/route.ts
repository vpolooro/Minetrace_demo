import { NextRequest, NextResponse } from 'next/server';
import { getWorkerFromRequest } from '@/lib/auth';
import {
  clockOutAttendanceLog,
  createAttendanceLog,
  getWorkerPortalData,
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

export async function GET(req: NextRequest) {
  const session = getWorkerFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Sesión de trabajador no válida o expirada.' },
      { status: 401 },
    );
  }

  try {
    const portalData = await getWorkerPortalData(session.workerId);
    if (!portalData) {
      return NextResponse.json(
        { error: 'Trabajador no encontrado o dado de baja.' },
        { status: 403 },
      );
    }
    return NextResponse.json(portalData);
  } catch (error) {
    console.error('Error loading worker portal:', error);
    return NextResponse.json(
      { error: 'No se pudo cargar su portal personal.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const session = getWorkerFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Debe iniciar sesión con su código y PIN de trabajador.' },
      { status: 401 },
    );
  }

  try {
    const portalData = await getWorkerPortalData(session.workerId);
    if (!portalData) {
      return NextResponse.json(
        { error: 'Trabajador dado de baja o inexistente.' },
        { status: 403 },
      );
    }

    const body = await req.json();
    const work_center =
      sanitizeText(body.work_center, 100) || portalData.worker.work_center;
    const work_zone = sanitizeText(body.work_zone, 120);
    const used_equipment = sanitizeText(body.used_equipment, 255);
    const used_unit_ids = sanitizeUnitIds(body.used_unit_ids);

    if (
      portalData.settings.presence.require_zone_and_equipment &&
      (!work_zone || (!used_equipment && used_unit_ids.length === 0))
    ) {
      return NextResponse.json(
        { error: 'Debe indicar la zona trabajada y el equipo o vehículo utilizado.' },
        { status: 400 },
      );
    }

    const status = assertValidEnum(
      body.status,
      ['en_jornada', 'completado'],
      'completado',
    );
    const clock_in = sanitizeTimeHHMM(body.clock_in, '07:00');
    const clock_out =
      status === 'en_jornada' || !body.clock_out
        ? null
        : sanitizeTimeHHMM(body.clock_out, '15:30');

    const manualHoursRaw = body.manual_worked_hours;
    const manual_worked_hours =
      portalData.settings.presence.allow_worker_manual_hours &&
      manualHoursRaw !== undefined &&
      manualHoursRaw !== null &&
      manualHoursRaw !== ''
        ? Math.min(24, sanitizePositiveNumber(manualHoursRaw, 0))
        : null;

    // Strictly bind worker_id to the authenticated worker's own ID
    const created = await createAttendanceLog({
      worker_id: session.workerId,
      work_date: sanitizeDateStr(body.work_date),
      work_center,
      role_performed: sanitizeRoleCode(
        body.role_performed,
        portalData.worker.role_type || 'planta',
      ),
      work_zone: work_zone || work_center,
      used_equipment,
      used_unit_ids,
      shift_label:
        sanitizeText(body.shift_label, 60) || portalData.worker.scheduled_shift,
      clock_in,
      clock_out,
      break_minutes: Math.min(
        240,
        sanitizeInt(
          body.break_minutes,
          portalData.settings.presence.default_break_minutes,
        ),
      ),
      status: clock_out === null ? 'en_jornada' : status,
      notes: sanitizeText(body.notes, 255),
      manual_worked_hours,
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating worker shift:', error);
    return NextResponse.json(
      { error: 'No se pudo registrar su jornada.' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const session = getWorkerFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Sesión de trabajador no válida o expirada.' },
      { status: 401 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de fichaje inválido.' }, { status: 400 });
    }
    const clockOut = sanitizeTimeHHMM(body.clock_out, '15:30');
    const breakMinutes = Math.min(240, sanitizeInt(body.break_minutes, 30));
    const notes = body.notes !== undefined ? sanitizeText(body.notes, 255) : undefined;
    const usedEquipment =
      body.used_equipment !== undefined ? sanitizeText(body.used_equipment, 255) : undefined;
    const usedUnitIds =
      body.used_unit_ids !== undefined ? sanitizeUnitIds(body.used_unit_ids) : undefined;

    // Enforce ownership via ownerWorkerId = session.workerId
    const updated = await clockOutAttendanceLog(
      id,
      clockOut,
      breakMinutes,
      notes,
      usedEquipment,
      usedUnitIds,
      session.workerId,
    );
    return NextResponse.json(updated);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'No se pudo cerrar la jornada.';
    return NextResponse.json({ error: msg }, { status: 403 });
  }
}
