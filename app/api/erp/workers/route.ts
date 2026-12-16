import { NextRequest, NextResponse } from 'next/server';
import { authorizeErpModule } from '@/lib/auth-rbac';
import { createWorker } from '@/lib/db';
import {
  sanitizePositiveNumber,
  sanitizeRoleCode,
  sanitizeText,
} from '@/lib/validation';

export async function POST(req: NextRequest) {
  const session = await authorizeErpModule(req, 'administracion', 'create');
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para dar de alta trabajadores.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const employee_code = sanitizeText(body.employee_code, 32).toUpperCase();
    const full_name = sanitizeText(body.full_name, 120);
    const work_center = sanitizeText(body.work_center, 100);

    if (!employee_code || !full_name || !work_center) {
      return NextResponse.json(
        { error: 'Código de empleado, nombre completo y centro de trabajo son obligatorios.' },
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
      active: body.active === false ? false : true,
      status: ['activo', 'baja', 'baja_enfermedad', 'vacaciones'].includes(body.status) ? body.status : 'activo',
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating worker:', error);
    return NextResponse.json(
      { error: 'No se pudo dar de alta al trabajador.' },
      { status: 500 },
    );
  }
}
