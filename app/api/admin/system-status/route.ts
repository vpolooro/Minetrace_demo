import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { getServerConnectionStatus, testActiveMariaDbConnection } from '@/lib/db';

export async function GET(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }
  return NextResponse.json(getServerConnectionStatus());
}

export async function POST(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }
  const result = await testActiveMariaDbConnection();
  return NextResponse.json(result, { status: result.ok ? 200 : 200 });
}
