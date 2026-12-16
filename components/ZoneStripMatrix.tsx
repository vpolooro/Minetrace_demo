'use client';

import { useMemo } from 'react';
import {
  AlertTriangle,
  Layers,
  MapPin,
  Maximize2,
  Users,
  ZoomIn,
} from 'lucide-react';
import type {
  AttendanceLog,
  ErpSnapshot,
  MapPoint,
  Stockpile,
  StockpileZoneMapConfig,
  WorkCenterMapConfig,
  WorkZonePerimeter,
  Worker,
} from '@/lib/types';
import { formatDateEs, formatNumber } from '@/lib/format';
import { CollapsibleSection } from './CollapsibleSection';

interface ZoneZoom {
  scale: number;
  tx: number;
  ty: number;
}

function computeZoneZoom(points: MapPoint[]): ZoneZoom {
  if (points.length === 0) return { scale: 1, tx: 0, ty: 0 };
  let minX = 100;
  let maxX = 0;
  let minY = 100;
  let maxY = 0;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const spanX = Math.max(16, (maxX - minX) * 1.28);
  const spanY = Math.max(16, (maxY - minY) * 1.28);
  const scale =
    Math.round(Math.min(3.5, Math.max(1.5, Math.min(100 / spanX, 100 / spanY))) * 100) /
    100;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const tx = Math.min(0, Math.max(100 - 100 * scale, 50 - cx * scale));
  const ty = Math.min(0, Math.max(100 - 100 * scale, 50 - cy * scale));
  return { scale, tx, ty };
}

function getPolygonCentroid(points: MapPoint[]): MapPoint {
  if (points.length === 0) return { x: 50, y: 50 };
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const p0 = points[i];
    const p1 = points[(i + 1) % points.length];
    const cross = p0.x * p1.y - p1.x * p0.y;
    area += cross;
    cx += (p0.x + p1.x) * cross;
    cy += (p0.y + p1.y) * cross;
  }
  if (Math.abs(area) < 0.001) {
    const avgX = points.reduce((s, p) => s + p.x, 0) / points.length;
    const avgY = points.reduce((s, p) => s + p.y, 0) / points.length;
    return { x: avgX, y: avgY };
  }
  return {
    x: Math.max(6, Math.min(94, cx / (3 * area))),
    y: Math.max(6, Math.min(94, cy / (3 * area))),
  };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getShortName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name;
  return `${parts[0]} ${parts[1][0]}.`;
}

function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

interface ResolvedWorkBalloon {
  worker: Worker;
  log?: AttendanceLog;
  x: number;
  y: number;
  inShift: boolean;
}

interface WorkZoneColumnItem {
  key: string;
  workCenter: string;
  photoUrl: string;
  zone: WorkZonePerimeter;
  zoom: ZoneZoom;
  balloons: ResolvedWorkBalloon[];
}

export function WorkZonesRowMatrix({
  data,
  title = 'Zonas de Trabajo Activas · Vista Zoom y Globos',
  defaultOpen = true,
  onOpenZoneMap,
}: {
  data: ErpSnapshot;
  title?: string;
  defaultOpen?: boolean;
  onOpenZoneMap?: (zoneId: string, workCenter: string) => void;
}) {
  const latestDate = useMemo(() => {
    const dates = data.attendanceLogs.map((l) => l.work_date).sort();
    return dates[dates.length - 1] ?? '2026-12-15';
  }, [data.attendanceLogs]);

  const workerById = useMemo(() => {
    const map = new Map<number, Worker>();
    for (const w of data.workers) map.set(w.id, w);
    return map;
  }, [data.workers]);

  const columns = useMemo<WorkZoneColumnItem[]>(() => {
    const maps: WorkCenterMapConfig[] = data.settings.general.work_center_maps ?? [];
    const logsForDate = data.attendanceLogs.filter(
      (l) => l.work_date === latestDate && l.status !== 'ausencia',
    );

    const logByWorker = new Map<number, AttendanceLog>();
    for (const l of logsForDate) {
      const prev = logByWorker.get(l.worker_id);
      if (!prev || l.status === 'en_jornada') {
        logByWorker.set(l.worker_id, l);
      }
    }

    const items: WorkZoneColumnItem[] = [];

    for (const mapCfg of maps) {
      if (!mapCfg.photo_url || mapCfg.zones.length === 0) continue;

      const savedPinsForDate = (mapCfg.worker_pins ?? []).filter(
        (p) => p.work_date === latestDate,
      );
      const savedPinByWorker = new Map(savedPinsForDate.map((p) => [p.worker_id, p]));

      for (const zone of mapCfg.zones) {
        const zoom = computeZoneZoom(zone.points);
        const centroid = getPolygonCentroid(zone.points);
        const normZone = normalizeText(zone.zone_name);

        const balloons: ResolvedWorkBalloon[] = [];
        const includedWorkerIds = new Set<number>();

        // 1. Explicitly pinned workers in this zone on latestDate
        for (const pin of savedPinsForDate) {
          const matchesZone =
            pin.zone_id === zone.id ||
            (pin.zone_name && normalizeText(pin.zone_name) === normZone);
          if (!matchesZone) continue;
          const worker = workerById.get(pin.worker_id);
          if (!worker) continue;
          includedWorkerIds.add(worker.id);
          const log = logByWorker.get(worker.id);
          balloons.push({
            worker,
            log,
            x: pin.x,
            y: pin.y,
            inShift: log ? log.status === 'en_jornada' : true,
          });
        }

        // 2. Auto-assigned workers from attendance logs for this zone without manual pin
        const autoWorkers: Array<{ worker: Worker; log: AttendanceLog }> = [];
        for (const log of logsForDate) {
          if (includedWorkerIds.has(log.worker_id)) continue;
          if (savedPinByWorker.has(log.worker_id)) continue;
          const normLogZone = normalizeText(log.work_zone || '');
          if (
            normLogZone === normZone ||
            (normLogZone && (normLogZone.includes(normZone) || normZone.includes(normLogZone)))
          ) {
            const worker = workerById.get(log.worker_id);
            if (worker) {
              includedWorkerIds.add(worker.id);
              autoWorkers.push({ worker, log });
            }
          }
        }

        autoWorkers.forEach((entry, idx) => {
          const angle = (idx * 2.2) % (Math.PI * 2);
          const radius = autoWorkers.length === 1 ? 0 : 4.5 + Math.floor(idx / 4) * 3.5;
          const px = Math.max(6, Math.min(94, centroid.x + Math.cos(angle) * radius));
          const py = Math.max(8, Math.min(92, centroid.y + Math.sin(angle) * radius));
          balloons.push({
            worker: entry.worker,
            log: entry.log,
            x: px,
            y: py,
            inShift: entry.log.status === 'en_jornada',
          });
        });

        items.push({
          key: `${mapCfg.work_center}::${zone.id}`,
          workCenter: mapCfg.work_center,
          photoUrl: mapCfg.photo_url,
          zone,
          zoom,
          balloons,
        });
      }
    }

    return items;
  }, [data.settings.general.work_center_maps, data.attendanceLogs, latestDate, workerById]);

  const totalBalloons = useMemo(
    () => columns.reduce((acc, col) => acc + col.balloons.length, 0),
    [columns],
  );

  if (columns.length === 0) {
    return null;
  }

  return (
    <CollapsibleSection
      title={title}
      subtitle={`Jornada ${formatDateEs(latestDate)}`}
      icon={<MapPin className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />}
      badge={
        <div className="flex items-center gap-3 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1 font-medium">
            <ZoomIn className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>{columns.length} zonas en fila</span>
          </span>
          <span className="inline-flex items-center gap-1 font-medium text-emerald-300">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{totalBalloons} operarios ubicados</span>
          </span>
        </div>
      }
      defaultOpen={defaultOpen}
    >
      {/* Single-Row Matrix: 1 row × N columns (horizontal scroll if needed, never wraps) */}
      <div className="p-3 bg-slate-50/70 rounded-b-lg">
        <div className="flex flex-nowrap gap-3 overflow-x-auto pb-1.5">
          {columns.map((col) => {
            const polyStr = col.zone.points.map((p) => `${p.x},${p.y}`).join(' ');
            return (
              <div
                key={col.key}
                onClick={() => onOpenZoneMap?.(col.zone.id, col.workCenter)}
                role={onOpenZoneMap ? 'button' : undefined}
                tabIndex={onOpenZoneMap ? 0 : undefined}
                onKeyDown={(e) => {
                  if (onOpenZoneMap && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onOpenZoneMap(col.zone.id, col.workCenter);
                  }
                }}
                className={`group shrink-0 flex-1 min-w-[260px] max-w-[420px] bg-white border border-slate-200 rounded-md overflow-hidden transition-all ${
                  onOpenZoneMap
                    ? 'cursor-pointer hover:border-amber-500 hover:shadow-md'
                    : ''
                }`}
              >
                {/* Zoomed Zone Viewport */}
                <div className="relative w-full aspect-[16/10] bg-slate-950 overflow-hidden select-none">
                  {/* Scaled Aerial Photo + Zone Perimeter */}
                  <div
                    className="absolute inset-0 will-change-transform transition-transform duration-300"
                    style={{
                      transform: `translate(${col.zoom.tx}%, ${col.zoom.ty}%) scale(${col.zoom.scale})`,
                      transformOrigin: '0 0',
                    }}
                  >
                    <img
                      src={col.photoUrl}
                      alt={col.zone.zone_name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      <polygon
                        points={polyStr}
                        fill={`${col.zone.color}38`}
                        stroke={col.zone.color}
                        strokeWidth={1.1 / Math.max(1, col.zoom.scale * 0.55)}
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>

                  {/* Crisp 1x Unscaled Worker Balloons Positioned at Zoomed Coordinates */}
                  <div className="absolute inset-0 pointer-events-none">
                    {col.balloons.map((b) => {
                      const sx = Math.max(
                        10,
                        Math.min(90, b.x * col.zoom.scale + col.zoom.tx),
                      );
                      const sy = Math.max(
                        18,
                        Math.min(88, b.y * col.zoom.scale + col.zoom.ty),
                      );
                      return (
                        <div
                          key={b.worker.id}
                          style={{ left: `${sx}%`, top: `${sy}%` }}
                          className="absolute -translate-x-1/2 -translate-y-full flex flex-col items-center z-10"
                        >
                          <div
                            className={`flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full shadow-md border text-[10px] font-semibold whitespace-nowrap ${
                              b.inShift
                                ? 'bg-slate-900/95 text-white border-emerald-400'
                                : 'bg-white/95 text-slate-900 border-amber-400'
                            }`}
                          >
                            {b.worker.photo_url ? (
                              <img
                                src={b.worker.photo_url}
                                alt={b.worker.full_name}
                                referrerPolicy="no-referrer"
                                className="h-4 w-4 rounded-full object-cover border border-white/60 shrink-0"
                              />
                            ) : (
                              <span
                                className="h-4 w-4 rounded-full flex items-center justify-center text-[8px] font-bold text-slate-950 shrink-0"
                                style={{ backgroundColor: col.zone.color }}
                              >
                                {getInitials(b.worker.full_name)}
                              </span>
                            )}
                            <span className="max-w-[92px] truncate">
                              {getShortName(b.worker.full_name)}
                            </span>
                          </div>
                          <div
                            className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[5px]"
                            style={{
                              borderTopColor: b.inShift ? '#34d399' : '#f59e0b',
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  {/* Top-Left Zone Color Badge */}
                  <div className="absolute top-2 left-2 z-20 flex items-center gap-1.5 bg-slate-950/80 backdrop-blur-xs text-white px-2 py-0.5 rounded text-[10px] font-semibold border border-white/15">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: col.zone.color }}
                    />
                    <span className="truncate max-w-[170px]">{col.zone.zone_name}</span>
                  </div>

                  {/* Top-Right Zoom Badge */}
                  <div className="absolute top-2 right-2 z-20 flex items-center gap-1 bg-slate-950/75 text-amber-300 px-1.5 py-0.5 rounded text-[10px] font-mono border border-white/10">
                    <span>{col.zoom.scale.toFixed(1)}x</span>
                    {onOpenZoneMap && (
                      <Maximize2 className="h-2.5 w-2.5 text-white opacity-80 group-hover:opacity-100" />
                    )}
                  </div>
                </div>

                {/* Column Card Footer */}
                <div className="px-3 py-2 flex items-center justify-between gap-2 bg-white border-t border-slate-100">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {col.zone.zone_name}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {col.workCenter}
                    </div>
                  </div>
                  <div
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                      col.balloons.length > 0
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}
                  >
                    <Users className="h-3 w-3" aria-hidden="true" />
                    <span>{col.balloons.length}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </CollapsibleSection>
  );
}

export function StockpileZonesRowMatrix({
  data,
  title = 'Zonas de Acopios · Matriz Visual de Existencias',
  defaultOpen = true,
  onOpenStockpileMap,
}: {
  data: ErpSnapshot;
  title?: string;
  defaultOpen?: boolean;
  onOpenStockpileMap?: (zoneName: string) => void;
}) {
  const stockpileById = useMemo(() => {
    const map = new Map<number, Stockpile>();
    for (const s of data.stockpiles) map.set(s.id, s);
    return map;
  }, [data.stockpiles]);

  const zoneCards = useMemo(() => {
    const configuredZones = data.settings.inventory.stockpile_zones ?? [];
    const maps: StockpileZoneMapConfig[] = data.settings.inventory.stockpile_zone_maps ?? [];
    const mapByZone = new Map<string, StockpileZoneMapConfig>();
    for (const m of maps) mapByZone.set(m.stockpile_zone, m);

    const orderedNames = [...configuredZones];
    for (const m of maps) {
      if (!orderedNames.includes(m.stockpile_zone)) {
        orderedNames.push(m.stockpile_zone);
      }
    }

    return orderedNames.map((zoneName) => {
      const cfg = mapByZone.get(zoneName);
      const polygons = (cfg?.polygons ?? [])
        .map((poly) => ({
          poly,
          stockpile: stockpileById.get(poly.stockpile_id),
          centroid: getPolygonCentroid(poly.points),
        }))
        .filter(
          (entry): entry is { poly: typeof entry.poly; stockpile: Stockpile; centroid: MapPoint } =>
            Boolean(entry.stockpile),
        );

      const totalTons = polygons.reduce((s, p) => s + p.stockpile.current_tons, 0);
      const lowAlerts = polygons.filter(
        (p) => p.stockpile.current_tons <= p.stockpile.min_alert_tons,
      ).length;

      return {
        zoneName,
        photoUrl: cfg?.photo_url || '',
        polygons,
        totalTons,
        lowAlerts,
      };
    });
  }, [
    data.settings.inventory.stockpile_zones,
    data.settings.inventory.stockpile_zone_maps,
    stockpileById,
  ]);

  if (zoneCards.length === 0) {
    return null;
  }

  return (
    <CollapsibleSection
      title={title}
      icon={<Layers className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />}
      badge={
        <div className="flex items-center gap-3 text-[11px] text-slate-300">
          <span>{zoneCards.length} zonas de acopio en fila</span>
          <span className="font-mono text-amber-300">
            {formatNumber(
              zoneCards.reduce((acc, z) => acc + z.totalTons, 0),
              0,
            )}{' '}
            t ubicadas
          </span>
        </div>
      }
      defaultOpen={defaultOpen}
    >
      {/* Single-Row Matrix: 1 row × N columns (horizontal scroll if needed, never wraps) */}
      <div className="p-3 bg-slate-50/70 rounded-b-lg">
        <div className="flex flex-nowrap gap-3 overflow-x-auto pb-1.5">
          {zoneCards.map((card) => (
            <div
              key={card.zoneName}
              onClick={() => onOpenStockpileMap?.(card.zoneName)}
              role={onOpenStockpileMap ? 'button' : undefined}
              tabIndex={onOpenStockpileMap ? 0 : undefined}
              onKeyDown={(e) => {
                if (onOpenStockpileMap && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onOpenStockpileMap(card.zoneName);
                }
              }}
              className={`group shrink-0 flex-1 min-w-[290px] max-w-[480px] bg-white border border-slate-200 rounded-md overflow-hidden transition-all ${
                onOpenStockpileMap
                  ? 'cursor-pointer hover:border-amber-500 hover:shadow-md'
                  : ''
              }`}
            >
              {/* Zone Photo + Colored Stockpile Polygons + Live Labels */}
              <div className="relative w-full aspect-[16/10] bg-slate-900 overflow-hidden select-none">
                {card.photoUrl ? (
                  <>
                    <img
                      src={card.photoUrl}
                      alt={card.zoneName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      {card.polygons.map(({ poly }) => (
                        <polygon
                          key={poly.id}
                          points={poly.points.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill={`${poly.color}42`}
                          stroke={poly.color}
                          strokeWidth="0.9"
                          strokeLinejoin="round"
                        />
                      ))}
                    </svg>

                    {/* Stockpile Live Labels */}
                    <div className="absolute inset-0 pointer-events-none">
                      {card.polygons.map(({ poly, stockpile, centroid }) => {
                        const isLow = stockpile.current_tons <= stockpile.min_alert_tons;
                        return (
                          <div
                            key={poly.id}
                            style={{ left: `${centroid.x}%`, top: `${centroid.y}%` }}
                            className="absolute -translate-x-1/2 -translate-y-1/2 z-10"
                          >
                            <div
                              className="px-1.5 py-0.5 rounded bg-slate-950/88 text-white shadow-md border text-[9px] leading-tight whitespace-nowrap"
                              style={{ borderColor: poly.color }}
                            >
                              <div className="flex items-center gap-1 font-bold">
                                <span
                                  className="h-1.5 w-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: poly.color }}
                                />
                                <span>{stockpile.code}</span>
                                <span className="font-mono text-amber-300">
                                  {formatNumber(stockpile.current_tons, 0)} t
                                </span>
                                {isLow && (
                                  <AlertTriangle className="h-2.5 w-2.5 text-red-400 shrink-0" />
                                )}
                              </div>
                              <div className="text-[8px] text-slate-200 max-w-[115px] truncate">
                                {stockpile.material_name}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-1.5 p-4 text-center">
                    <Layers className="h-6 w-6 opacity-50" aria-hidden="true" />
                    <span>Sin foto asignada (configurar en Administración)</span>
                  </div>
                )}

                <div className="absolute top-2 left-2 z-20 bg-slate-950/80 backdrop-blur-xs text-white px-2 py-0.5 rounded text-[10px] font-semibold border border-white/15 max-w-[82%] truncate">
                  {card.zoneName}
                </div>
                {onOpenStockpileMap && (
                  <div className="absolute top-2 right-2 z-20 bg-slate-950/75 text-amber-300 p-1 rounded border border-white/10 opacity-85 group-hover:opacity-100">
                    <Maximize2 className="h-3 w-3" />
                  </div>
                )}
              </div>

              {/* Card Footer */}
              <div className="px-3 py-2 flex items-center justify-between gap-2 bg-white border-t border-slate-100">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {card.zoneName}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {card.polygons.length}{' '}
                    {card.polygons.length === 1 ? 'acopio dibujado' : 'acopios dibujados'}
                    {card.lowAlerts > 0 && (
                      <span className="text-red-600 font-semibold ml-1.5">
                        · {card.lowAlerts} bajo mín.
                      </span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 font-mono text-xs font-bold text-slate-900 tabular-nums bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                  {formatNumber(card.totalTons, 0)} t
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </CollapsibleSection>
  );
}
