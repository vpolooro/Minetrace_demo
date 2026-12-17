import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { createBackupZipBuffer } from '@/lib/backup-zip';
import { exportErpBackupBundle } from '@/lib/db';

export async function GET(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }

  try {
    const search = req.nextUrl.searchParams;
    const includeData = search.get('data') !== '0';
    const includePhotos = search.get('photos') !== '0';
    const includeConfig = search.get('config') !== '0';

    if (!includeData && !includePhotos && !includeConfig) {
      return NextResponse.json(
        { error: 'Seleccione al menos un apartado para generar la copia de seguridad.' },
        { status: 400 },
      );
    }

    const bundle = await exportErpBackupBundle();
    const { buffer } = await createBackupZipBuffer(bundle, {
      includeData,
      includePhotos,
      includeConfig,
      exportedBy: session.username,
    });

    const stamp = new Date()
      .toISOString()
      .slice(0, 16)
      .replace('T', '_')
      .replace(':', '-');
    const filename = `minetrace-backup-${stamp}.zip`;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error generating backup ZIP:', error);
    return NextResponse.json(
      { error: 'No se pudo generar el archivo ZIP de copia de seguridad.' },
      { status: 500 },
    );
  }
}
