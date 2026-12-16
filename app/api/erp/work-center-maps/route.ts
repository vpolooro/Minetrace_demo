import { NextRequest, NextResponse } from 'next/server';
import { getErpUserFromRequest } from '@/lib/auth';
import { authorizeAnyErpModule, authorizeErpModule } from '@/lib/auth-rbac';
import { saveWorkCenterMap, saveWorkCenterWorkerPins } from '@/lib/db';
import {
  sanitizeDateStr,
  sanitizeImageUrl,
  sanitizeInt,
  sanitizeText,
} from '@/lib/validation';
import type { MapPoint, WorkZonePerimeter, WorkerMapPin } from '@/lib/types';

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

function sanitizeZones(raw: unknown): WorkZonePerimeter[] {
  if (!Array.isArray(raw)) return [];
  const zones: WorkZonePerimeter[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const z = item as Partial<WorkZonePerimeter>;
    const zone_name = sanitizeText(z.zone_name, 120);
    if (!zone_name || !Array.isArray(z.points) || z.points.length < 3) continue;
    const points: MapPoint[] = z.points
      .slice(0, 200)
      .filter((pt) => pt && typeof pt === 'object')
      .map((pt) => ({
        x: clampPct((pt as MapPoint).x),
        y: clampPct((pt as MapPoint).y),
      }));
    if (points.length < 3) continue;
    zones.push({
      id: sanitizeText(z.id, 64) || `zone-${zones.length + 1}`,
      zone_name,
      color: sanitizeHexColor(z.color),
      points,
      notes: sanitizeText(z.notes, 240),
    });
    if (zones.length >= 60) break;
  }
  return zones;
}

function sanitizeWorkerPins(raw: unknown): WorkerMapPin[] {
  if (!Array.isArray(raw)) return [];
  const pins: WorkerMapPin[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Partial<WorkerMapPin>;
    const worker_id = sanitizeInt(p.worker_id, 0);
    if (worker_id <= 0) continue;
    const work_date = sanitizeDateStr(p.work_date);
    const key = `${worker_id}:${work_date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pins.push({
      worker_id,
      work_date,
      zone_id: sanitizeText(p.zone_id, 64) || undefined,
      zone_name: sanitizeText(p.zone_name, 120) || undefined,
      x: clampPct(p.x),
      y: clampPct(p.y),
      note: sanitizeText(p.note, 200) || undefined,
    });
    if (pins.length >= 250) break;
  }
  return pins;
}

export async function PUT(req: NextRequest) {
  const baseSession = getErpUserFromRequest(req);
  if (!baseSession) {
    return NextResponse.json(
      { error: 'Sesión ERP no válida o expirada.' },
      { status: 401 },
    );
  }

  try {
    const body = await req.json();
    const work_center = sanitizeText(body.work_center, 120);
    if (!work_center) {
      return NextResponse.json(
        { error: 'El centro de trabajo es obligatorio.' },
        { status: 400 },
      );
    }

    const worker_pins = sanitizeWorkerPins(body.worker_pins);
    const pinsOnly = body.pins_only === true;

    if (pinsOnly) {
      const session = await authorizeAnyErpModule(req, [
        { moduleId: 'presencia', action: 'modify' },
        { moduleId: 'presencia', action: 'create' },
        { moduleId: 'administracion', action: 'modify' },
      ]);
      if (!session) {
        return NextResponse.json(
          { error: 'Tu rol no tiene permiso para colocar o mover globos de trabajadores.' },
          { status: 403 },
        );
      }
      const maps = await saveWorkCenterWorkerPins(work_center, worker_pins);
      return NextResponse.json({ work_center_maps: maps });
    }

    const adminSession = await authorizeErpModule(req, 'administracion', 'modify');
    if (!adminSession) {
      return NextResponse.json(
        { error: 'Solo perfiles con permiso de modificación en Administración pueden editar fotos y poligonales de zonas.' },
        { status: 403 },
      );
    }

    const photo_url = sanitizeImageUrl(body.photo_url);
    const zones = sanitizeZones(body.zones);

    const maps = await saveWorkCenterMap({
      work_center,
      photo_url,
      zones,
      worker_pins,
    });

    return NextResponse.json({ work_center_maps: maps });
  } catch (error) {
    console.error('Error saving work center map:', error);
    return NextResponse.json(
      { error: 'No se pudo guardar el plano del centro de trabajo.' },
      { status: 500 },
    );
  }
}
