import { NextRequest, NextResponse } from 'next/server';
import { authorizeAnyErpModule, authorizeErpModule } from '@/lib/auth-rbac';
import {
  createMaintenanceTask,
  deleteMaintenanceTask,
  updateMaintenanceStatus,
  updateMaintenanceTask,
} from '@/lib/db';
import {
  assertValidEnum,
  sanitizeDateStr,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeText,
} from '@/lib/validation';

export async function POST(req: NextRequest) {
  const session = await authorizeErpModule(req, 'flota', 'create');
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para crear órdenes de mantenimiento.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const unit_id = sanitizeInt(body.unit_id, 0);
    const title = sanitizeText(body.title, 140);
    if (unit_id <= 0 || !title) {
      return NextResponse.json(
        { error: 'Unidad de flota y título de la tarea son obligatorios.' },
        { status: 400 },
      );
    }

    const status = assertValidEnum(
      body.status,
      ['previsto', 'en_curso', 'completado'],
      'previsto',
    );
    const scheduled_date = sanitizeDateStr(body.scheduled_date);

    const created = await createMaintenanceTask({
      unit_id,
      task_type: assertValidEnum(
        body.task_type,
        ['preventivo', 'correctivo', 'averia', 'revision'],
        'preventivo',
      ),
      title,
      description: sanitizeText(body.description, 1000) || title,
      status,
      priority: assertValidEnum(body.priority, ['baja', 'media', 'alta', 'critica'], 'media'),
      scheduled_date,
      completed_date: status === 'completado' ? sanitizeDateStr(body.completed_date, scheduled_date) : null,
      odometer_km: sanitizeInt(body.odometer_km, 0),
      engine_hours: sanitizePositiveNumber(body.engine_hours, 0),
      parts_cost_eur: sanitizePositiveNumber(body.parts_cost_eur, 0),
      labor_cost_eur: sanitizePositiveNumber(body.labor_cost_eur, 0),
      workshop_provider: sanitizeText(body.workshop_provider, 120) || 'Taller Propio Cantera',
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating maintenance task:', error);
    return NextResponse.json({ error: 'No se pudo registrar la orden de mantenimiento.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'flota', action: 'modify' },
    { moduleId: 'administracion', action: 'modify' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para modificar tareas de mantenimiento.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }

    if (body.full_edit === true) {
      if (session.role !== 'administrador') {
        return NextResponse.json(
          { error: 'Solo el administrador puede editar todos los parámetros de la orden.' },
          { status: 403 },
        );
      }
      const nextStatus =
        body.status !== undefined
          ? assertValidEnum(
              body.status,
              ['previsto', 'en_curso', 'completado'] as const,
              'previsto',
            )
          : undefined;
      const updated = await updateMaintenanceTask(id, {
        unit_id: body.unit_id !== undefined ? Math.max(1, sanitizeInt(body.unit_id, 1)) : undefined,
        task_type:
          body.task_type !== undefined
            ? assertValidEnum(
                body.task_type,
                ['preventivo', 'correctivo', 'averia', 'revision'] as const,
                'preventivo',
              )
            : undefined,
        title: body.title !== undefined ? sanitizeText(body.title, 140) : undefined,
        description: body.description !== undefined ? sanitizeText(body.description, 1000) : undefined,
        status: nextStatus,
        priority:
          body.priority !== undefined
            ? assertValidEnum(body.priority, ['baja', 'media', 'alta', 'critica'] as const, 'media')
            : undefined,
        scheduled_date:
          body.scheduled_date !== undefined ? sanitizeDateStr(body.scheduled_date) : undefined,
        completed_date:
          body.completed_date !== undefined
            ? body.completed_date
              ? sanitizeDateStr(body.completed_date)
              : null
            : undefined,
        odometer_km:
          body.odometer_km !== undefined ? sanitizeInt(body.odometer_km, 0) : undefined,
        engine_hours:
          body.engine_hours !== undefined
            ? sanitizePositiveNumber(body.engine_hours, 0)
            : undefined,
        parts_cost_eur:
          body.parts_cost_eur !== undefined
            ? sanitizePositiveNumber(body.parts_cost_eur, 0)
            : undefined,
        labor_cost_eur:
          body.labor_cost_eur !== undefined
            ? sanitizePositiveNumber(body.labor_cost_eur, 0)
            : undefined,
        workshop_provider:
          body.workshop_provider !== undefined
            ? sanitizeText(body.workshop_provider, 120)
            : undefined,
      });
      return NextResponse.json(updated);
    }

    const status = assertValidEnum(
      body.status,
      ['previsto', 'en_curso', 'completado'],
      'completado',
    );
    const updated = await updateMaintenanceStatus(id, status);
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating maintenance task:', error);
    return NextResponse.json({ error: 'No se pudo actualizar la tarea.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await authorizeErpModule(req, 'administracion', 'modify');
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para eliminar órdenes de mantenimiento.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }
    await deleteMaintenanceTask(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting maintenance task:', error);
    return NextResponse.json({ error: 'No se pudo eliminar la tarea.' }, { status: 500 });
  }
}
