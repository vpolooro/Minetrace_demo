import { NextRequest, NextResponse } from 'next/server';
import { authorizeAnyErpModule } from '@/lib/auth-rbac';
import { createDocument, deleteDocument, updateDocument } from '@/lib/db';
import {
  assertValidEnum,
  sanitizeDateStr,
  sanitizeInt,
  sanitizePositiveNumber,
  sanitizeText,
} from '@/lib/validation';

const MAX_FILE_URL_LENGTH = 7_500_000; // ~5 MB base64 data URL

function sanitizeDocumentFileUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_FILE_URL_LENGTH) {
    throw new Error('El archivo adjunto supera el límite máximo permitido (5 MB).');
  }
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    /^data:(application\/pdf|image\/(png|jpeg|webp)|text\/plain);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  throw new Error('La URL del documento debe usar http(s):// o ser un archivo PDF/imagen válido.');
}

export async function POST(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'documentos', action: 'create' },
    { moduleId: 'administracion', action: 'create' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para subir o registrar documentos.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const title = sanitizeText(body.title, 160);
    if (!title) {
      return NextResponse.json({ error: 'El título del documento es obligatorio.' }, { status: 400 });
    }

    let safeFileUrl: string | undefined;
    try {
      safeFileUrl = sanitizeDocumentFileUrl(body.file_url);
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : 'Archivo o URL no válidos.' },
        { status: 400 },
      );
    }

    const category = assertValidEnum(
      body.category,
      ['Calidad', 'Ambiental', 'Permisos', 'PRL', 'Otro'] as const,
      'Calidad',
    );
    const entity_type = assertValidEnum(
      body.entity_type,
      ['cantera', 'maquina', 'cliente', 'general'] as const,
      'cantera',
    );
    const entity_id =
      body.entity_id !== undefined && body.entity_id !== null && body.entity_id !== ''
        ? sanitizeInt(body.entity_id, 0)
        : null;
    const entity_name = sanitizeText(body.entity_name, 140) || 'Cantera General';
    const issue_date = sanitizeDateStr(body.issue_date);
    const expiry_date =
      body.expiry_date && String(body.expiry_date).trim() !== ''
        ? sanitizeDateStr(body.expiry_date)
        : null;

    const created = await createDocument({
      title,
      category,
      entity_type,
      entity_id,
      entity_name,
      file_url: safeFileUrl,
      file_name: sanitizeText(body.file_name, 200) || 'documento.pdf',
      file_size_kb: sanitizePositiveNumber(body.file_size_kb, 500),
      issue_date,
      expiry_date,
      tags: body.tags,
      notes: sanitizeText(body.notes, 1000),
      uploaded_by: session.fullName || session.username || 'Administrador',
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error('Error creating document:', error);
    return NextResponse.json({ error: 'No se pudo guardar el documento.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'documentos', action: 'modify' },
    { moduleId: 'administracion', action: 'modify' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Tu rol no tiene permiso para modificar documentos.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de documento inválido.' }, { status: 400 });
    }

    let safeFileUrl: string | null | undefined;
    if (body.file_url !== undefined) {
      if (!body.file_url || String(body.file_url).trim() === '') {
        safeFileUrl = null;
      } else {
        try {
          safeFileUrl = sanitizeDocumentFileUrl(body.file_url) ?? null;
        } catch (e) {
          return NextResponse.json(
            { error: e instanceof Error ? e.message : 'Archivo o URL no válidos.' },
            { status: 400 },
          );
        }
      }
    }

    const updated = await updateDocument(id, {
      title: body.title !== undefined ? sanitizeText(body.title, 160) : undefined,
      category:
        body.category !== undefined
          ? assertValidEnum(body.category, ['Calidad', 'Ambiental', 'Permisos', 'PRL', 'Otro'] as const, 'Calidad')
          : undefined,
      entity_type:
        body.entity_type !== undefined
          ? assertValidEnum(body.entity_type, ['cantera', 'maquina', 'cliente', 'general'] as const, 'cantera')
          : undefined,
      entity_id:
        body.entity_id !== undefined
          ? body.entity_id !== null && body.entity_id !== ''
            ? sanitizeInt(body.entity_id, 0)
            : null
          : undefined,
      entity_name: body.entity_name !== undefined ? sanitizeText(body.entity_name, 140) : undefined,
      file_url: safeFileUrl,
      file_name: body.file_name !== undefined ? sanitizeText(body.file_name, 200) : undefined,
      file_size_kb: body.file_size_kb !== undefined ? sanitizePositiveNumber(body.file_size_kb, 500) : undefined,
      issue_date: body.issue_date !== undefined ? sanitizeDateStr(body.issue_date) : undefined,
      expiry_date:
        body.expiry_date !== undefined
          ? body.expiry_date && String(body.expiry_date).trim() !== ''
            ? sanitizeDateStr(body.expiry_date)
            : null
          : undefined,
      tags: body.tags !== undefined ? body.tags : undefined,
      notes: body.notes !== undefined ? sanitizeText(body.notes, 1000) : undefined,
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating document:', error);
    return NextResponse.json({ error: 'No se pudo actualizar el documento.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await authorizeAnyErpModule(req, [
    { moduleId: 'documentos', action: 'modify' },
    { moduleId: 'administracion', action: 'modify' },
  ]);
  if (!session) {
    return NextResponse.json(
      { error: 'Permisos insuficientes para eliminar documentos.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }
    await deleteDocument(id);
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    console.error('Error deleting document:', error);
    return NextResponse.json({ error: 'No se pudo eliminar el documento.' }, { status: 500 });
  }
}
