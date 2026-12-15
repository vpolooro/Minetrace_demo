import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

export async function GET() {
  try {
    const sqlPath = path.resolve(process.cwd(), 'database', 'schema_mariadb.sql');
    const content = await fs.readFile(sqlPath, 'utf8');
    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': 'application/sql; charset=utf-8',
        'Content-Disposition': 'attachment; filename="schema_mariadb.sql"',
      },
    });
  } catch (error) {
    console.error('Error serving MariaDB schema:', error);
    return NextResponse.json({ error: 'No se encontró el script SQL.' }, { status: 500 });
  }
}
