import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { MAX_BACKUP_ZIP_BYTES, parseBackupZipBuffer } from '@/lib/backup-zip';
import { restoreErpBackupBundle } from '@/lib/db';

export async function POST(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'Adjunte un archivo .zip válido para analizar o restaurar.' },
        { status: 400 },
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { error: 'El archivo ZIP seleccionado está vacío.' },
        { status: 400 },
      );
    }
    if (file.size > MAX_BACKUP_ZIP_BYTES) {
      return NextResponse.json(
        { error: 'El archivo ZIP supera el límite máximo permitido de 60 MB.' },
        { status: 413 },
      );
    }

    const mode = formData.get('mode') === 'inspect' ? 'inspect' : 'restore';
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const { inspect, bundle } = await parseBackupZipBuffer(buffer);

    if (mode === 'inspect') {
      return NextResponse.json({
        ok: true,
        mode: 'inspect',
        inspect,
      });
    }

    const restoreData = formData.get('restoreData') !== '0';
    const restorePhotos = formData.get('restorePhotos') !== '0';
    const restoreConfig = formData.get('restoreConfig') !== '0';

    if (!restoreData && !restorePhotos && !restoreConfig) {
      return NextResponse.json(
        { error: 'Seleccione al menos un bloque a restaurar (Datos, Fotos o Configuración).' },
        { status: 400 },
      );
    }

    const result = await restoreErpBackupBundle(bundle, {
      restoreData: restoreData && inspect.hasData,
      restorePhotos: restorePhotos && inspect.hasPhotos,
      restoreConfig: restoreConfig && inspect.hasConfig,
    });

    return NextResponse.json({
      ok: true,
      mode: 'restore',
      inspect,
      result,
      message: 'Copia de seguridad restaurada correctamente desde el archivo ZIP.',
    });
  } catch (error) {
    console.error('Error restoring backup ZIP:', error);
    const msg =
      error instanceof Error
        ? error.message
        : 'No se pudo procesar o restaurar el archivo ZIP.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
