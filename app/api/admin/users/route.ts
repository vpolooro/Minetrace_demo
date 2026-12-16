import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { createAppUser, updateAppUser } from '@/lib/db';
import { APP_USER_ROLE_CODES } from '@/lib/permissions';
import { assertValidEnum, sanitizeInt, sanitizeText } from '@/lib/validation';

export async function POST(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const username = sanitizeText(body.username, 60).toLowerCase();
    const full_name = sanitizeText(body.full_name, 120);
    const email = sanitizeText(body.email, 140);
    const password = typeof body.password === 'string' ? body.password.trim() : '';

    if (!username || !full_name || password.length < 4) {
      return NextResponse.json(
        { error: 'Usuario, nombre completo y contraseña (mín. 4 caracteres) son obligatorios.' },
        { status: 400 },
      );
    }

    const created = await createAppUser({
      username,
      full_name,
      email,
      role: assertValidEnum(
        body.role,
        APP_USER_ROLE_CODES,
        'consulta',
      ),
      password,
      active: body.active === false ? false : true,
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'No se pudo crear el usuario.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = getErpUserFromRequest(req, ['administrador']);
  if (!session) {
    return NextResponse.json(
      { error: 'Acceso restringido al rol de Administrador.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const id = sanitizeInt(body.id, 0);
    if (id <= 0) {
      return NextResponse.json({ error: 'ID de usuario inválido.' }, { status: 400 });
    }

    const updated = await updateAppUser(id, {
      username:
        body.username !== undefined && sanitizeText(body.username, 60)
          ? sanitizeText(body.username, 60).toLowerCase()
          : undefined,
      full_name: body.full_name !== undefined ? sanitizeText(body.full_name, 120) : undefined,
      email: body.email !== undefined ? sanitizeText(body.email, 140) : undefined,
      role:
        body.role !== undefined
          ? assertValidEnum(
              body.role,
              APP_USER_ROLE_CODES,
              'consulta',
            )
          : undefined,
      active: typeof body.active === 'boolean' ? body.active : undefined,
      new_password:
        typeof body.new_password === 'string' && body.new_password.trim().length >= 4
          ? body.new_password.trim()
          : undefined,
    });

    return NextResponse.json(updated);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'No se pudo actualizar el usuario.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
