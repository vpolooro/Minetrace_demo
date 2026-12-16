import { NextRequest, NextResponse } from 'next/server';
import { authorizeErpModule } from '@/lib/auth-rbac';
import { saveStockpileZoneMap } from '@/lib/db';
import { sanitizeImageUrl, sanitizeInt, sanitizeText } from '@/lib/validation';
import type { MapPoint, StockpileMapPolygon } from '@/lib/types';

function clampPct(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 50;
  return Math.round(Math.max(0, Math.min(100, n)) * 100) / 100;
}

function sanitizeHexColor(value: unknown): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    return value.trim();
  }
  return '#f59e0b';
}

function sanitizePolygons(raw: unknown): StockpileMapPolygon[] {
  if (!Array.isArray(raw)) return [];
  const polygons: StockpileMapPolygon[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<StockpileMapPolygon>;
    const stockpile_id = sanitizeInt(p.stockpile_id, 0);
    if (stockpile_id <= 0 || !Array.isArray(p.points) || p.points.length < 3) {
      continue;
    }
    const points: MapPoint[] = p.points
      .slice(0, 200)
      .filter((pt) => pt && typeof pt === 'object')
      .map((pt) => ({
        x: clampPct((pt as MapPoint).x),
        y: clampPct((pt as MapPoint).y),
      }));
    if (points.length < 3) continue;
    polygons.push({
      id: sanitizeText(p.id, 64) || `sp-poly-${polygons.length + 1}`,
      stockpile_id,
      color: sanitizeHexColor(p.color),
      points,
      notes: sanitizeText(p.notes, 240),
    });
    if (polygons.length >= 60) break;
  }
  return polygons;
}

export async function PUT(req: NextRequest) {
  const session = await authorizeErpModule(req, 'administracion', 'modify');
  if (!session) {
    return NextResponse.json(
      { error: 'Solo perfiles con permiso de modificación en Administración pueden editar zonas de acopio y sus poligonales.' },
      { status: 403 },
    );
  }

  try {
    const body = await req.json();
    const stockpile_zone = sanitizeText(body.stockpile_zone, 120);
    if (!stockpile_zone) {
      return NextResponse.json(
        { error: 'La zona de acopio es obligatoria.' },
        { status: 400 },
      );
    }

    const photo_url = sanitizeImageUrl(body.photo_url);
    const polygons = sanitizePolygons(body.polygons);

    const maps = await saveStockpileZoneMap({
      stockpile_zone,
      photo_url,
      polygons,
    });

    return NextResponse.json({ stockpile_zone_maps: maps });
  } catch (error) {
    console.error('Error saving stockpile zone map:', error);
    return NextResponse.json(
      { error: 'No se pudo guardar el plano de la zona de acopio.' },
      { status: 500 },
    );
  }
}
