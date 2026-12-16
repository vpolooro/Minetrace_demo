import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { getErpSettings, getErpSnapshot } from '@/lib/db';
import { hasModulePermission } from '@/lib/permissions';

export async function GET(req: NextRequest) {
  const session = getErpUserFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { error: 'Sesión ERP no válida o expirada.' },
      { status: 401 },
    );
  }

  try {
    const settings = await getErpSettings();
    const canReadAdmin =
      session.role === 'administrador' ||
      hasModulePermission(
        session.role,
        'administracion',
        'read',
        settings.role_permissions,
        settings.user_permissions,
        session.userId,
      );
    const snapshot = await getErpSnapshot(canReadAdmin);
    return NextResponse.json(snapshot);
  } catch (error) {
    console.error('Error loading ERP snapshot:', error);
    return NextResponse.json(
      { error: 'No se pudo cargar el estado operativo del ERP.' },
      { status: 500 },
    );
  }
}
