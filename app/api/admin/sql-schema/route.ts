import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import {
  ensureMariaDbSchema,
  getMariaDbTablesStatus,
  isMariaDbConfigured,
  syncMariaDbWorkspace,
} from '@/lib/db';

export async function GET(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }

  const status = await getMariaDbTablesStatus();
  return NextResponse.json(status);
}

export async function POST(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }

  let action: 'create_tables' | 'sync_now' = 'create_tables';
  let seedIfEmpty = false;

  try {
    const body = (await req.json()) as {
      action?: unknown;
      seedIfEmpty?: unknown;
    };
    if (body?.action === 'sync_now') {
      action = 'sync_now';
    }
    if (body?.seedIfEmpty === true) {
      seedIfEmpty = true;
    }
  } catch {
    // Allow empty JSON body, defaulting to create_tables
  }

  if (!isMariaDbConfigured()) {
    const status = await getMariaDbTablesStatus();
    return NextResponse.json({
      ...status,
      ok: false,
      message:
        'Modo vista previa local activo. Defina MARIADB_HOST, MARIADB_USER, MARIADB_PASSWORD y MARIADB_DATABASE en el servidor para crear tablas y sincronizar MariaDB.',
    });
  }

  try {
    if (action === 'sync_now') {
      const result = await syncMariaDbWorkspace();
      return NextResponse.json(result);
    }

    const { createdCount, seededRows } = await ensureMariaDbSchema({
      force: true,
      seedIfEmpty,
    });
    const status = await getMariaDbTablesStatus();

    const parts: string[] = [];
    if (createdCount > 0) {
      parts.push(`${createdCount} tabla(s) nuevas creadas`);
    } else {
      parts.push(`Las ${status.tables.length} tablas ya existen y han sido verificadas`);
    }
    if (seededRows > 0) {
      parts.push(`${seededRows} registro(s) iniciales insertados`);
    }

    return NextResponse.json({
      ...status,
      ok: true,
      createdCount,
      seededRows,
      message: `${parts.join(' · ')} en ${status.target.database}.`,
    });
  } catch (error) {
    console.error('Error in /api/admin/sql-schema POST:', error);
    return NextResponse.json(
      {
        error:
          'No se pudo ejecutar la operación SQL sobre el servidor MariaDB configurado. Verifique la conexión y los permisos del usuario SQL.',
      },
      { status: 500 },
    );
  }
}
