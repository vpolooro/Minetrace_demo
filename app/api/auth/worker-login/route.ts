import { NextRequest, NextResponse } from 'next/server';
import { signSessionToken } from '@/lib/auth';
import {
  authenticateWorker,
  claimWorkerInitialPin,
  getPublicWorkerDirectory,
} from '@/lib/db';
import { sanitizeInt, sanitizeText } from '@/lib/validation';

export async function GET() {
  try {
    const directory = await getPublicWorkerDirectory();
    return NextResponse.json(directory);
  } catch (error) {
    console.error('Error loading worker directory:', error);
    return NextResponse.json(
      { error: 'No se pudo cargar el directorio de trabajadores.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const mode = body.mode === 'claim_pin' ? 'claim_pin' : 'login';
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

    if (pin.length < 4 || pin.length > 16) {
      return NextResponse.json(
        { error: 'La clave o PIN de acceso debe tener entre 4 y 16 caracteres.' },
        { status: 400 },
      );
    }

    if (mode === 'claim_pin') {
      const workerId = sanitizeInt(body.worker_id, 0);
      if (workerId <= 0) {
        return NextResponse.json({ error: 'Trabajador inválido.' }, { status: 400 });
      }
      const worker = await claimWorkerInitialPin(workerId, pin);
      if (!worker) {
        return NextResponse.json(
          { error: 'Trabajador no encontrado o dado de baja.' },
          { status: 404 },
        );
      }
      const session = {
        type: 'worker' as const,
        workerId: worker.id,
        employeeCode: worker.employee_code,
        fullName: worker.full_name,
        roleType: worker.role_type,
      };
      const token = signSessionToken(session);
      return NextResponse.json({ token, worker, session });
    }

    const identifier = sanitizeText(body.identifier, 32) || String(sanitizeInt(body.worker_id, 0));
    if (!identifier || identifier === '0') {
      return NextResponse.json(
        { error: 'Seleccione su ficha o introduzca su código de trabajador.' },
        { status: 400 },
      );
    }

    const worker = await authenticateWorker(identifier, pin);
    if (!worker) {
      return NextResponse.json(
        { error: 'PIN incorrecto, trabajador dado de baja o acceso aún no activado.' },
        { status: 401 },
      );
    }

    const session = {
      type: 'worker' as const,
      workerId: worker.id,
      employeeCode: worker.employee_code,
      fullName: worker.full_name,
      roleType: worker.role_type,
    };
    const token = signSessionToken(session);

    return NextResponse.json({ token, worker, session });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'No se pudo validar el acceso del trabajador.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
