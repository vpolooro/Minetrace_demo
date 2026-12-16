import { NextRequest, NextResponse } from 'next/server';
import { authorizeAnyErpModule, authorizeErpModule } from '@/lib/auth-rbac';
import {
  createComplianceDeadline,
  deleteComplianceDeadline,
  renewComplianceDeadline,
  updateComplianceDeadline,
} from '@/lib/db';
import {
  assertValidEnum,
  sanitizeDateStr,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeText,
} from '@/lib/validation';

const DEADLINE_TYPES = [
  'ITV',
  'Seguro',
  'Tarjeta Transporte',
  'Tacógrafo',
  'Revisión Oficial',
  'Certificado CE / Industria',
  'Otro',
] as const;

export async function POST(req: NextRequest) {
  const session = await authorizeErpModule(req, 'flota', 'create');
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para registrar plazos y vencimientos.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const unit_id = sanitizeInt(body.unit_id, 0);
    const reference_number = sanitizeText(body.reference_number, 80);
    const issuer = sanitizeText(body.issuer, 120);

    if (unit_id <= 0 || !reference_number || !issuer) {
      return NextResponse.json(
        { error: 'Unidad, referencia y entidad emisora son obligatorios.' },
        { status: 400 },
      );
    }

    const created = await createComplianceDeadline({
      unit_id,
      deadline_type: assertValidEnum(body.deadline_type, DEADLINE_TYPES, 'ITV'),
      reference_number,
      issuer,
      due_date: sanitizeDateStr(body.due_date),
      alert_days_before: Math.max(1, sanitizeInt(body.alert_days_before, 30)),
      annual_cost_eur: sanitizePositiveNumber(body.annual_cost_eur, 0),
      status: assertValidEnum(body.status, ['vigente', 'renovado', 'vencido'], 'vigente'),
      notes: sanitizeText(body.notes, 255),
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating compliance deadline:', error);
    return NextResponse.json({ error: 'No se pudo registrar el plazo.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'flota', action: 'modify' },
    { moduleId: 'administracion', action: 'modify' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para renovar o editar vencimientos.' },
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
          { error: 'Solo el administrador puede editar todos los parámetros del plazo.' },
          { status: 403 },
        );
      }
      const updated = await updateComplianceDeadline(id, {
        unit_id: body.unit_id !== undefined ? Math.max(1, sanitizeInt(body.unit_id, 1)) : undefined,
        deadline_type:
          body.deadline_type !== undefined
            ? assertValidEnum(body.deadline_type, DEADLINE_TYPES, 'ITV')
            : undefined,
        reference_number:
          body.reference_number !== undefined
            ? sanitizeText(body.reference_number, 80)
            : undefined,
        issuer: body.issuer !== undefined ? sanitizeText(body.issuer, 120) : undefined,
        due_date: body.due_date !== undefined ? sanitizeDateStr(body.due_date) : undefined,
        alert_days_before:
          body.alert_days_before !== undefined
            ? Math.max(1, sanitizeInt(body.alert_days_before, 30))
            : undefined,
        annual_cost_eur:
          body.annual_cost_eur !== undefined
            ? sanitizePositiveNumber(body.annual_cost_eur, 0)
            : undefined,
        status:
          body.status !== undefined
            ? assertValidEnum(body.status, ['vigente', 'renovado', 'vencido'] as const, 'vigente')
            : undefined,
        notes: body.notes !== undefined ? sanitizeText(body.notes, 255) : undefined,
      });
      return NextResponse.json(updated);
    }

    const newDueDate = sanitizeDateStr(body.due_date);
    const updated = await renewComplianceDeadline(id, newDueDate);
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error renewing deadline:', error);
    return NextResponse.json({ error: 'No se pudo actualizar el vencimiento.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await authorizeErpModule(req, 'administracion', 'modify');
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para eliminar plazos y vencimientos.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }
    await deleteComplianceDeadline(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting deadline:', error);
    return NextResponse.json({ error: 'No se pudo eliminar el vencimiento.' }, { status: 500 });
  }
}
