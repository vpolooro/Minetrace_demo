import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { getErpSnapshot } from '@/lib/db';

export async function GET(req: NextRequest) {
  const session = getErpUserFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Sesión ERP no válida o expirada.' },
      { status: 401 },
    );
  }

  try {
    const snapshot = await getErpSnapshot(session.role === 'administrador');
    return NextResponse.json(snapshot);
  } catch (error) {
    console.error('Error loading ERP snapshot:', error);
    return NextResponse.json(
      { error: 'No se pudo cargar el estado operativo del ERP.' },
      { status: 500 },
    );
  }
}
