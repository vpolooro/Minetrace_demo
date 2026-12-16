'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Crosshair,
  Edit3,
  ImagePlus,
  Layers,
  Lock,
  MapPin,
  Maximize2,
  Minimize2,
  MousePointer2,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Truck,
  Undo2,
  Upload,
  UserCheck,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AttendanceLog,
  ErpSnapshot,
  MapPoint,
  WorkCenterMapConfig,
  WorkZonePerimeter,
  Worker,
  WorkerMapPin,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { formatDateEs, getWorkerRoleLabel } from '@/lib/format';
import { CollapsibleSection } from '@/components/CollapsibleSection';

const ZONE_PALETTE = [
  { hex: '#f59e0b', label: 'Ámbar' },
  { hex: '#0ea5e9', label: 'Azul' },
  { hex: '#10b981', label: 'Esmeralda' },
  { hex: '#8b5cf6', label: 'Violeta' },
  { hex: '#ef4444', label: 'Rojo' },
  { hex: '#ec4899', label: 'Rosa' },
  { hex: '#14b8a6', label: 'Turquesa' },
  { hex: '#f97316', label: 'Naranja' },
] as const;

type EditorMode = 'view' | 'draw_zone' | 'place_worker';

interface ZoomState {
  scale: number;
  tx: number;
  ty: number;
  focusedZoneId: string | null;
}

const DEFAULT_ZOOM: ZoomState = {
  scale: 1,
  tx: 0,
  ty: 0,
  focusedZoneId: null,
};

function computeZoomForPoints(points: MapPoint[], zoneId: string): ZoomState {
  if (points.length === 0) return DEFAULT_ZOOM;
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
  const spanX = Math.max(16, (maxX - minX) * 1.32);
  const spanY = Math.max(16, (maxY - minY) * 1.32);
  const scale = Math.round(Math.min(3.6, Math.max(1.55, Math.min(100 / spanX, 100 / spanY))) * 100) / 100;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const tx = Math.min(0, Math.max(100 - 100 * scale, 50 - cx * scale));
  const ty = Math.min(0, Math.max(100 - 100 * scale, 50 - cy * scale));
  return { scale, tx, ty, focusedZoneId: zoneId };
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
  area *= 0.5;
  if (Math.abs(area) < 0.001) {
    const avgX = points.reduce((s, p) => s + p.x, 0) / points.length;
    const avgY = points.reduce((s, p) => s + p.y, 0) / points.length;
    return { x: avgX, y: avgY };
  }
  return {
    x: Math.max(4, Math.min(96, cx / (6 * area))),
    y: Math.max(6, Math.min(94, cy / (6 * area))),
  };
}

function pointInPolygon(pt: MapPoint, polygon: MapPoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 0.00001) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function getSpreadPosition(center: MapPoint, index: number, total: number): MapPoint {
  if (total <= 1) return center;
  const radius = Math.min(7.5, 3.5 + total * 0.6);
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  return {
    x: Math.max(4, Math.min(96, Math.round((center.x + Math.cos(angle) * radius) * 100) / 100)),
    y: Math.max(8, Math.min(92, Math.round((center.y + Math.sin(angle) * (radius * 1.12)) * 100) / 100)),
  };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getShortName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return name;
  return `${parts[0]} ${parts[1][0]}.`;
}

function normalizeZoneKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

let zoneIdCounter = 0;
function createZoneId(): string {
  zoneIdCounter += 1;
  return `zone-${Date.now()}-${zoneIdCounter}`;
}

interface RenderedBalloon {
  worker: Worker;
  log: AttendanceLog | null;
  x: number;
  y: number;
  zoneId?: string;
  zoneName?: string;
  isManualPin: boolean;
}

export function WorkCenterMapBoard({
  data,
  onRefresh,
  canEditZones = false,
  canEditPins = true,
  initialFocusZone,
}: {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  canEditZones?: boolean;
  canEditPins?: boolean;
  initialFocusZone?: { zoneId: string; workCenter: string } | null;
}) {
  const workCenters = useMemo(() => {
    const list = Array.from(
      new Set(
        [
          ...(data.settings?.general?.work_centers ?? []),
          ...data.workers.map((w) => w.work_center),
          ...data.attendanceLogs.map((l) => l.work_center),
        ].filter(Boolean),
      ),
    );
    return list.length > 0 ? list : ['Cantera Norte · Frente Calizo'];
  }, [data.settings?.general?.work_centers, data.workers, data.attendanceLogs]);

  const workZonesCatalog = useMemo(() => {
    return Array.from(
      new Set(
        [
          ...(data.settings?.general?.work_zones ?? []),
          ...data.attendanceLogs.map((l) => l.work_zone),
        ].filter(Boolean),
      ),
    );
  }, [data.settings?.general?.work_zones, data.attendanceLogs]);

  const latestShiftDate = useMemo(() => {
    if (data.attendanceLogs.length === 0) return '2026-12-15';
    const sorted = [...data.attendanceLogs]
      .map((l) => l.work_date.slice(0, 10))
      .sort((a, b) => b.localeCompare(a));
    return sorted[0] || '2026-12-15';
  }, [data.attendanceLogs]);

  const [selectedCenter, setSelectedCenter] = useState<string>(
    initialFocusZone?.workCenter && workCenters.includes(initialFocusZone.workCenter)
      ? initialFocusZone.workCenter
      : workCenters[0],
  );
  const [selectedDate, setSelectedDate] = useState<string>(latestShiftDate);
  const [filterByCenterOnly, setFilterByCenterOnly] = useState(false);

  function getSavedMapForCenter(center: string): WorkCenterMapConfig {
    const allMaps = data.settings?.general?.work_center_maps ?? [];
    const found = allMaps.find((m) => m.work_center === center);
    if (found) return found;
    return {
      work_center: center,
      photo_url: '',
      zones: [],
      worker_pins: [],
    };
  }

  const initialMap = getSavedMapForCenter(selectedCenter);
  const [photoUrl, setPhotoUrl] = useState<string>(initialMap.photo_url);
  const [zones, setZones] = useState<WorkZonePerimeter[]>(initialMap.zones);
  const [workerPins, setWorkerPins] = useState<WorkerMapPin[]>(initialMap.worker_pins);

  const [mode, setMode] = useState<EditorMode>('view');
  const [draftPoints, setDraftPoints] = useState<MapPoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<MapPoint | null>(null);
  const [draftZoneName, setDraftZoneName] = useState<string>(
    workZonesCatalog[0] ?? 'Frente Calizo Nivel 1',
  );
  const [customZoneName, setCustomZoneName] = useState<string>('');
  const [draftZoneNotes, setDraftZoneNotes] = useState<string>('');
  const [draftColor, setDraftColor] = useState<string>(ZONE_PALETTE[0].hex);
  const [redrawingZoneId, setRedrawingZoneId] = useState<string | null>(null);

  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);
  const [selectedVertexIndex, setSelectedVertexIndex] = useState<number | null>(null);
  const [draggingVertex, setDraggingVertex] = useState<{
    zoneId: string;
    pointIndex: number;
  } | null>(null);

  const [placingWorkerId, setPlacingWorkerId] = useState<number | null>(null);
  const [draggingWorkerId, setDraggingWorkerId] = useState<number | null>(null);
  const [dragHoverZoneId, setDragHoverZoneId] = useState<string | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState<number | null>(null);

  const [zoom, setZoom] = useState<ZoomState>(() => {
    if (initialFocusZone?.zoneId) {
      const target = initialMap.zones.find((z) => z.id === initialFocusZone.zoneId);
      if (target) return computeZoomForPoints(target.points, target.id);
    }
    return DEFAULT_ZOOM;
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [showPhotoUrlInput, setShowPhotoUrlInput] = useState(false);
  const [photoUrlDraft, setPhotoUrlDraft] = useState('');

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const stageRef = useRef<HTMLDivElement | null>(null);
  const hasDraggedRef = useRef(false);
  const justDraggedRef = useRef(false);
  const latestZonesRef = useRef<WorkZonePerimeter[]>(zones);

  // Close fullscreen with Escape key
  useEffect(() => {
    if (!isFullscreen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  function updateZonesState(next: WorkZonePerimeter[]) {
    latestZonesRef.current = next;
    setZones(next);
  }

  function startNewZoneDraw() {
    if (!canEditZones) return;
    setMode('draw_zone');
    setRedrawingZoneId(null);
    setDraftPoints([]);
    setHoverPoint(null);
    setCustomZoneName('');
    setDraftZoneNotes('');
    setDraftColor(ZONE_PALETTE[zones.length % ZONE_PALETTE.length].hex);
    setEditingZoneId(null);
    setSelectedVertexIndex(null);
    setPlacingWorkerId(null);
    setSelectedWorkerId(null);
    setErrorMsg('');
  }

  function startRedrawZone(zone: WorkZonePerimeter) {
    if (!canEditZones) return;
    setMode('draw_zone');
    setRedrawingZoneId(zone.id);
    setDraftPoints([]);
    setHoverPoint(null);
    setCustomZoneName(zone.zone_name);
    setDraftZoneNotes(zone.notes ?? '');
    setDraftColor(zone.color);
    setEditingZoneId(null);
    setSelectedVertexIndex(null);
    setPlacingWorkerId(null);
    setSelectedWorkerId(null);
    setErrorMsg('');
  }

  function handleSelectCenter(nextCenter: string) {
    setSelectedCenter(nextCenter);
    const nextConfig = getSavedMapForCenter(nextCenter);
    setPhotoUrl(nextConfig.photo_url);
    updateZonesState(nextConfig.zones);
    setWorkerPins(nextConfig.worker_pins);
    setDraftPoints([]);
    setHoverPoint(null);
    setRedrawingZoneId(null);
    setEditingZoneId(null);
    setSelectedVertexIndex(null);
    setSelectedWorkerId(null);
    setPlacingWorkerId(null);
    setZoom(DEFAULT_ZOOM);
    setMode('view');
    setErrorMsg('');
  }

  function handleFocusZone(zone: WorkZonePerimeter) {
    if (zoom.focusedZoneId === zone.id && zoom.scale > 1.05) {
      setZoom(DEFAULT_ZOOM);
    } else {
      setZoom(computeZoomForPoints(zone.points, zone.id));
    }
  }

  function handleStepZoom(delta: number) {
    setZoom((prev) => {
      const nextScale = Math.round(Math.max(1, Math.min(3.8, prev.scale + delta)) * 100) / 100;
      if (nextScale <= 1.01) return DEFAULT_ZOOM;
      const centerX = prev.scale > 1 ? (50 - prev.tx) / prev.scale : 50;
      const centerY = prev.scale > 1 ? (50 - prev.ty) / prev.scale : 50;
      const tx = Math.min(0, Math.max(100 - 100 * nextScale, 50 - centerX * nextScale));
      const ty = Math.min(0, Math.max(100 - 100 * nextScale, 50 - centerY * nextScale));
      return { scale: nextScale, tx, ty, focusedZoneId: prev.focusedZoneId };
    });
  }

  const configuredRoles = data.settings?.general?.worker_roles;

  const dayLogsByWorker = useMemo(() => {
    const map = new Map<number, AttendanceLog>();
    const logsForDate = data.attendanceLogs.filter((l) => {
      if (l.work_date.slice(0, 10) !== selectedDate) return false;
      if (filterByCenterOnly && l.work_center !== selectedCenter) return false;
      return true;
    });
    for (const log of logsForDate) {
      const existing = map.get(log.worker_id);
      if (!existing || log.status === 'en_jornada') {
        map.set(log.worker_id, log);
      }
    }
    return map;
  }, [data.attendanceLogs, selectedDate, filterByCenterOnly, selectedCenter]);

  const datePins = useMemo(
    () => workerPins.filter((p) => p.work_date.slice(0, 10) === selectedDate),
    [workerPins, selectedDate],
  );

  const renderedBalloons = useMemo<RenderedBalloon[]>(() => {
    const result: RenderedBalloon[] = [];
    const placedWorkerIds = new Set<number>();

    for (const pin of datePins) {
      const worker = data.workers.find((w) => w.id === pin.worker_id);
      if (!worker) continue;
      placedWorkerIds.add(worker.id);
      const containingZone = zones.find((z) => pointInPolygon({ x: pin.x, y: pin.y }, z.points));
      result.push({
        worker,
        log: dayLogsByWorker.get(worker.id) ?? null,
        x: pin.x,
        y: pin.y,
        zoneId: containingZone?.id ?? pin.zone_id,
        zoneName: containingZone?.zone_name ?? pin.zone_name,
        isManualPin: true,
      });
    }

    const autoByZone = new Map<string, { worker: Worker; log: AttendanceLog; zone: WorkZonePerimeter }[]>();
    for (const [workerId, log] of dayLogsByWorker.entries()) {
      if (placedWorkerIds.has(workerId)) continue;
      const worker = data.workers.find((w) => w.id === workerId);
      if (!worker) continue;
      const targetKey = normalizeZoneKey(log.work_zone);
      const matchedZone = zones.find((z) => {
        const zKey = normalizeZoneKey(z.zone_name);
        return zKey === targetKey || zKey.includes(targetKey) || targetKey.includes(zKey);
      });
      if (!matchedZone) continue;
      const group = autoByZone.get(matchedZone.id) ?? [];
      group.push({ worker, log, zone: matchedZone });
      autoByZone.set(matchedZone.id, group);
    }

    for (const items of autoByZone.values()) {
      const centroid = getPolygonCentroid(items[0].zone.points);
      items.forEach((item, idx) => {
        const pos = getSpreadPosition(centroid, idx, items.length);
        placedWorkerIds.add(item.worker.id);
        result.push({
          worker: item.worker,
          log: item.log,
          x: pos.x,
          y: pos.y,
          zoneId: item.zone.id,
          zoneName: item.zone.zone_name,
          isManualPin: false,
        });
      });
    }

    return result;
  }, [datePins, dayLogsByWorker, data.workers, zones]);

  const workersCountByZone = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of renderedBalloons) {
      if (b.zoneId) {
        counts.set(b.zoneId, (counts.get(b.zoneId) ?? 0) + 1);
      }
    }
    return counts;
  }, [renderedBalloons]);

  const placedWorkerIdSet = useMemo(
    () => new Set(renderedBalloons.map((b) => b.worker.id)),
    [renderedBalloons],
  );

  const shiftWorkersList = useMemo(() => {
    const list: { worker: Worker; log: AttendanceLog | null; placed: boolean }[] = [];
    for (const [workerId, log] of dayLogsByWorker.entries()) {
      const worker = data.workers.find((w) => w.id === workerId);
      if (!worker) continue;
      list.push({ worker, log, placed: placedWorkerIdSet.has(worker.id) });
    }
    return list.sort((a, b) => {
      if (a.log?.status === 'en_jornada' && b.log?.status !== 'en_jornada') return -1;
      if (b.log?.status === 'en_jornada' && a.log?.status !== 'en_jornada') return 1;
      return a.worker.full_name.localeCompare(b.worker.full_name);
    });
  }, [dayLogsByWorker, data.workers, placedWorkerIdSet]);

  const otherActiveWorkers = useMemo(() => {
    return data.workers.filter((w) => w.active && !dayLogsByWorker.has(w.id));
  }, [data.workers, dayLogsByWorker]);

  const selectedBalloon = useMemo(
    () => renderedBalloons.find((b) => b.worker.id === selectedWorkerId) ?? null,
    [renderedBalloons, selectedWorkerId],
  );

  const editingZone = useMemo(
    () => (canEditZones && editingZoneId ? zones.find((z) => z.id === editingZoneId) ?? null : null),
    [canEditZones, editingZoneId, zones],
  );

  const focusedZone = useMemo(
    () => (zoom.focusedZoneId ? zones.find((z) => z.id === zoom.focusedZoneId) ?? null : null),
    [zoom.focusedZoneId, zones],
  );

  async function persistMap(
    nextPhotoUrl: string,
    nextZones: WorkZonePerimeter[],
    nextPins: WorkerMapPin[],
    successText?: string,
    pinsOnly = false,
  ) {
    setSaving(true);
    setErrorMsg('');
    try {
      const payload =
        pinsOnly || !canEditZones
          ? {
              work_center: selectedCenter,
              pins_only: true,
              worker_pins: nextPins,
            }
          : {
              work_center: selectedCenter,
              photo_url: nextPhotoUrl,
              zones: nextZones,
              worker_pins: nextPins,
            };
      const res = await erpFetch('/api/erp/work-center-maps', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo guardar el plano.');
      if (successText) {
        setStatusMsg(successText);
        setTimeout(() => setStatusMsg(''), 3500);
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar el plano.');
    } finally {
      setSaving(false);
    }
  }

  function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!canEditZones) return;
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setErrorMsg('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const maxW = 1600;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
          setPhotoUrl(dataUrl);
          void persistMap(dataUrl, zones, workerPins, 'Fotografía del centro actualizada.');
        }
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  function handleApplyPhotoUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!canEditZones) return;
    const trimmed = photoUrlDraft.trim();
    if (!trimmed) return;
    setPhotoUrl(trimmed);
    setShowPhotoUrlInput(false);
    setPhotoUrlDraft('');
    void persistMap(trimmed, zones, workerPins, 'Fotografía del centro actualizada.');
  }

  function handleLoadSamplePhoto() {
    if (!canEditZones) return;
    const sampleUrl = '/images/quarry_aerial_center.jpg';
    setPhotoUrl(sampleUrl);
    void persistMap(sampleUrl, zones, workerPins, 'Vista aérea de muestra cargada.');
  }

  // Maps client pointer coordinates accurately into 0..100 image space at ANY zoom/pan level
  function getRelativePoint(clientX: number, clientY: number): MapPoint | null {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = ((clientY - rect.top) / rect.height) * 100;
    return {
      x: Math.round(Math.max(1, Math.min(99, x)) * 100) / 100,
      y: Math.round(Math.max(1, Math.min(99, y)) * 100) / 100,
    };
  }

  function upsertWorkerPin(workerId: number, pt: MapPoint, saveNow: boolean) {
    const containingZone = zones.find((z) => pointInPolygon(pt, z.points));
    const nextPin: WorkerMapPin = {
      worker_id: workerId,
      work_date: selectedDate,
      zone_id: containingZone?.id,
      zone_name: containingZone?.zone_name,
      x: pt.x,
      y: pt.y,
    };
    const filtered = workerPins.filter(
      (p) => !(p.worker_id === workerId && p.work_date.slice(0, 10) === selectedDate),
    );
    const nextPins = [...filtered, nextPin];
    setWorkerPins(nextPins);
    if (saveNow) {
      const worker = data.workers.find((w) => w.id === workerId);
      const zoneText = containingZone ? ` en "${containingZone.zone_name}"` : '';
      void persistMap(
        photoUrl,
        zones,
        nextPins,
        `Globo de ${worker?.full_name ?? 'trabajador'} colocado${zoneText}.`,
        true,
      );
    }
    return nextPins;
  }

  function handleRemoveWorkerPin(workerId: number) {
    const nextPins = workerPins.filter(
      (p) => !(p.worker_id === workerId && p.work_date.slice(0, 10) === selectedDate),
    );
    setWorkerPins(nextPins);
    setSelectedWorkerId(null);
    void persistMap(photoUrl, zones, nextPins, 'Globo retirado del plano.', true);
  }

  function handleCanvasClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!photoUrl) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;

    if (canEditZones && mode === 'draw_zone') {
      if (draftPoints.length >= 3) {
        const first = draftPoints[0];
        const dist = Math.hypot(pt.x - first.x, pt.y - first.y);
        if (dist < 2.6) {
          finishDrawingZone();
          return;
        }
      }
      if (draftPoints.length > 0) {
        const prev = draftPoints[draftPoints.length - 1];
        if (Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.7) {
          return;
        }
      }
      setDraftPoints((prev) => [...prev, pt]);
      return;
    }

    if (mode === 'place_worker' && placingWorkerId !== null) {
      upsertWorkerPin(placingWorkerId, pt, true);
      setSelectedWorkerId(placingWorkerId);
      setPlacingWorkerId(null);
      setMode('view');
      return;
    }

    if (mode === 'view' && !draggingWorkerId && !draggingVertex) {
      if (justDraggedRef.current) {
        justDraggedRef.current = false;
        return;
      }
      setSelectedWorkerId(null);
      setSelectedVertexIndex(null);
    }
  }

  function handleCanvasDoubleClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!photoUrl) return;
    if (canEditZones && mode === 'draw_zone' && draftPoints.length >= 3) {
      e.preventDefault();
      finishDrawingZone();
      return;
    }

    // In view mode (when not editing vertices), double-clicking a zone zooms straight onto it!
    if (mode === 'view' && !editingZoneId) {
      e.preventDefault();
      const pt = getRelativePoint(e.clientX, e.clientY);
      if (!pt) return;
      const clickedZone = zones.find((z) => pointInPolygon(pt, z.points));
      if (clickedZone) {
        handleFocusZone(clickedZone);
      } else if (zoom.scale > 1.05) {
        setZoom(DEFAULT_ZOOM);
      }
    }
  }

  function finishDrawingZone() {
    if (!canEditZones) return;
    if (draftPoints.length < 3) {
      setErrorMsg('Marque al menos 3 puntos para cerrar la poligonal de la zona.');
      return;
    }
    const finalName = (
      customZoneName.trim() ||
      draftZoneName.trim() ||
      'Nueva Zona'
    ).slice(0, 120);
    const finalNotes = draftZoneNotes.trim().slice(0, 240);

    let nextZones: WorkZonePerimeter[];
    let message: string;

    if (redrawingZoneId) {
      nextZones = zones.map((z) =>
        z.id === redrawingZoneId
          ? {
              ...z,
              zone_name: finalName,
              color: draftColor,
              points: draftPoints,
              notes: finalNotes,
            }
          : z,
      );
      message = `Poligonal de "${finalName}" actualizada (${draftPoints.length} vértices).`;
    } else {
      const newZone: WorkZonePerimeter = {
        id: createZoneId(),
        zone_name: finalName,
        color: draftColor,
        points: draftPoints,
        notes: finalNotes,
      };
      nextZones = [...zones, newZone];
      message = `Zona "${finalName}" guardada (${draftPoints.length} vértices).`;
    }

    updateZonesState(nextZones);
    setDraftPoints([]);
    setHoverPoint(null);
    setCustomZoneName('');
    setDraftZoneNotes('');
    setRedrawingZoneId(null);
    setMode('view');
    void persistMap(photoUrl, nextZones, workerPins, message);
  }

  function handleInsertVertexOnEdge(
    zoneId: string,
    afterIndex: number,
    midpoint: MapPoint,
    pointerId: number,
    targetEl: HTMLDivElement,
  ) {
    if (!canEditZones) return;
    const targetZone = zones.find((z) => z.id === zoneId);
    if (!targetZone) return;
    const nextPoints = [
      ...targetZone.points.slice(0, afterIndex + 1),
      midpoint,
      ...targetZone.points.slice(afterIndex + 1),
    ];
    const nextZones = zones.map((z) =>
      z.id === zoneId ? { ...z, points: nextPoints } : z,
    );
    updateZonesState(nextZones);
    const newIndex = afterIndex + 1;
    setSelectedVertexIndex(newIndex);
    hasDraggedRef.current = true;
    setDraggingVertex({ zoneId, pointIndex: newIndex });
    try {
      targetEl.setPointerCapture(pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  }

  function handleDeleteVertex(zoneId: string, pointIndex: number) {
    if (!canEditZones) return;
    const targetZone = zones.find((z) => z.id === zoneId);
    if (!targetZone) return;
    if (targetZone.points.length <= 3) {
      setErrorMsg('Una poligonal cerrada necesita al menos 3 vértices.');
      return;
    }
    const nextPoints = targetZone.points.filter((_, idx) => idx !== pointIndex);
    const nextZones = zones.map((z) =>
      z.id === zoneId ? { ...z, points: nextPoints } : z,
    );
    updateZonesState(nextZones);
    setSelectedVertexIndex(null);
    void persistMap(
      photoUrl,
      nextZones,
      workerPins,
      `Vértice eliminado (${nextPoints.length} vértices restantes).`,
    );
  }

  function handleDeleteZone(zoneId: string) {
    if (!canEditZones) return;
    const target = zones.find((z) => z.id === zoneId);
    const nextZones = zones.filter((z) => z.id !== zoneId);
    const nextPins = workerPins.map((p) =>
      p.zone_id === zoneId ? { ...p, zone_id: undefined, zone_name: undefined } : p,
    );
    updateZonesState(nextZones);
    setWorkerPins(nextPins);
    if (editingZoneId === zoneId) {
      setEditingZoneId(null);
      setSelectedVertexIndex(null);
    }
    if (zoom.focusedZoneId === zoneId) {
      setZoom(DEFAULT_ZOOM);
    }
    void persistMap(
      photoUrl,
      nextZones,
      nextPins,
      `Zona "${target?.zone_name ?? ''}" eliminada.`,
    );
  }

  function handleUpdateZoneMeta(
    zoneId: string,
    patch: Partial<Pick<WorkZonePerimeter, 'zone_name' | 'color' | 'notes'>>,
  ) {
    if (!canEditZones) return;
    const nextZones = zones.map((z) => (z.id === zoneId ? { ...z, ...patch } : z));
    updateZonesState(nextZones);
    void persistMap(photoUrl, nextZones, workerPins, 'Cambios de la zona guardados.');
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;

    if (canEditZones && mode === 'draw_zone') {
      setHoverPoint(pt);
    }

    if (canEditZones && draggingVertex) {
      hasDraggedRef.current = true;
      const nextZones = latestZonesRef.current.map((z) =>
        z.id === draggingVertex.zoneId
          ? {
              ...z,
              points: z.points.map((p, idx) =>
                idx === draggingVertex.pointIndex ? pt : p,
              ),
            }
          : z,
      );
      updateZonesState(nextZones);
      return;
    }

    if (draggingWorkerId !== null) {
      hasDraggedRef.current = true;
      const containingZone = zones.find((z) => pointInPolygon(pt, z.points));
      setDragHoverZoneId(containingZone?.id ?? null);
      upsertWorkerPin(draggingWorkerId, pt, false);
    }
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (canEditZones && draggingVertex) {
      const wasDragged = hasDraggedRef.current;
      setDraggingVertex(null);
      justDraggedRef.current = wasDragged;
      if (wasDragged) {
        void persistMap(
          photoUrl,
          latestZonesRef.current,
          workerPins,
          'Perímetro actualizado.',
        );
      }
      hasDraggedRef.current = false;
      return;
    }

    if (draggingWorkerId !== null) {
      const workerId = draggingWorkerId;
      const wasDragged = hasDraggedRef.current;
      setDraggingWorkerId(null);
      setDragHoverZoneId(null);
      justDraggedRef.current = wasDragged;
      if (wasDragged) {
        const pt = getRelativePoint(e.clientX, e.clientY);
        if (pt) {
          upsertWorkerPin(workerId, pt, true);
        }
      }
      hasDraggedRef.current = false;
    }
  }

  function handleQuickPlaceWorker(worker: Worker, log: AttendanceLog | null) {
    if (!photoUrl) {
      setErrorMsg('No hay fotografía configurada para este centro de trabajo.');
      return;
    }
    let targetZone: WorkZonePerimeter | undefined = focusedZone ?? undefined;
    if (!targetZone && log?.work_zone) {
      const key = normalizeZoneKey(log.work_zone);
      targetZone = zones.find((z) => {
        const zk = normalizeZoneKey(z.zone_name);
        return zk === key || zk.includes(key) || key.includes(zk);
      });
    }
    if (!targetZone && zones.length > 0) {
      targetZone = zones[0];
    }

    const baseCenter = targetZone ? getPolygonCentroid(targetZone.points) : { x: 50, y: 50 };
    const existingInZone = targetZone
      ? renderedBalloons.filter((b) => b.zoneId === targetZone?.id).length
      : renderedBalloons.length;
    const pos = getSpreadPosition(baseCenter, existingInZone, existingInZone + 1);
    upsertWorkerPin(worker.id, pos, true);
    setSelectedWorkerId(worker.id);
  }

  function handleMoveWorkerToZone(workerId: number, targetZone: WorkZonePerimeter) {
    const center = getPolygonCentroid(targetZone.points);
    const existingInZone = renderedBalloons.filter(
      (b) => b.zoneId === targetZone.id && b.worker.id !== workerId,
    ).length;
    const pos = getSpreadPosition(center, existingInZone, existingInZone + 1);
    upsertWorkerPin(workerId, pos, true);
  }

  function handleAutoPlaceAllShiftWorkers() {
    if (!photoUrl) {
      setErrorMsg('No hay fotografía configurada para este centro de trabajo.');
      return;
    }
    if (shiftWorkersList.length === 0) {
      setErrorMsg('No hay trabajadores con fichaje registrado en esta fecha.');
      return;
    }

    const otherDatesPins = workerPins.filter(
      (p) => p.work_date.slice(0, 10) !== selectedDate,
    );
    const grouped = new Map<
      string,
      { worker: Worker; log: AttendanceLog | null; zone?: WorkZonePerimeter }[]
    >();

    for (const item of shiftWorkersList) {
      let matchedZone: WorkZonePerimeter | undefined;
      if (item.log?.work_zone) {
        const key = normalizeZoneKey(item.log.work_zone);
        matchedZone = zones.find((z) => {
          const zk = normalizeZoneKey(z.zone_name);
          return zk === key || zk.includes(key) || key.includes(zk);
        });
      }
      const groupKey = matchedZone?.id ?? '__unmatched__';
      const arr = grouped.get(groupKey) ?? [];
      arr.push({ ...item, zone: matchedZone });
      grouped.set(groupKey, arr);
    }

    const newPinsForDate: WorkerMapPin[] = [];
    for (const [groupKey, items] of grouped.entries()) {
      const baseCenter =
        groupKey !== '__unmatched__' && items[0].zone
          ? getPolygonCentroid(items[0].zone.points)
          : { x: 50, y: 85 };
      items.forEach((item, idx) => {
        const pos = getSpreadPosition(baseCenter, idx, items.length);
        newPinsForDate.push({
          worker_id: item.worker.id,
          work_date: selectedDate,
          zone_id: item.zone?.id,
          zone_name: item.zone?.zone_name,
          x: pos.x,
          y: pos.y,
        });
      });
    }

    const mergedPins = [...otherDatesPins, ...newPinsForDate];
    setWorkerPins(mergedPins);
    void persistMap(
      photoUrl,
      zones,
      mergedPins,
      `${newPinsForDate.length} globos de trabajadores colocados según su zona de jornada.`,
      true,
    );
  }

  async function handleSyncShiftZone(log: AttendanceLog, newZoneName: string) {
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/attendance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: log.id,
          action: 'assign_zone',
          work_zone: newZoneName,
          work_center: selectedCenter,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo actualizar la zona del fichaje.');
      setStatusMsg(`Zona del fichaje actualizada a "${newZoneName}".`);
      setTimeout(() => setStatusMsg(''), 3500);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al sincronizar zona.');
    } finally {
      setSaving(false);
    }
  }

  // Counter-scale UI elements slightly when zoomed so balloons and zone badges remain crisp
  const uiCounterScale = zoom.scale > 1 ? 1 / Math.pow(zoom.scale, 0.72) : 1;

  const mapViewportContent = !photoUrl ? (
    <div className="aspect-video w-full rounded-lg border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center p-8 text-center">
      <div className="p-3 rounded-full bg-amber-50 border border-amber-200 mb-3">
        <ImagePlus className="h-7 w-7 text-amber-600" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">
        Sin fotografía para «{selectedCenter}»
      </h3>
      {canEditZones ? (
        <>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            Suba una foto aérea, plano o captura del centro de trabajo para trazar las poligonales de las zonas y ubicar a los trabajadores en jornada.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 cursor-pointer shadow-xs">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Subir Fotografía del Centro</span>
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={handleLoadSamplePhoto}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Usar Vista Aérea de Muestra</span>
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs text-slate-500 mt-1 max-w-md flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          <span>
            La fotografía y las zonas de trabajo se configuran desde Administración → Empresa y Centros.
          </span>
        </p>
      )}
    </div>
  ) : (
    <div className={`space-y-3 ${isFullscreen ? 'flex flex-col h-full' : ''}`}>
      {/* Zoomable Viewport Container */}
      <div
        className={`relative w-full overflow-hidden rounded-lg border border-slate-700/60 bg-slate-950 shadow-sm select-none touch-none ${
          isFullscreen ? 'flex-1 min-h-0 flex items-center justify-center' : ''
        }`}
      >
        {/* Floating Zoom & Fullscreen Controls Overlay */}
        <div className="absolute top-3 right-3 z-40 flex items-center gap-1.5 bg-slate-950/85 backdrop-blur-xs border border-slate-700 rounded-md p-1 shadow-lg">
          {focusedZone && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold text-amber-300 border-r border-slate-700 mr-0.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: focusedZone.color }}
              />
              <span className="max-w-[140px] truncate">{focusedZone.zone_name}</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => handleStepZoom(0.45)}
            title="Acercar zoom"
            className="p-1.5 text-slate-200 hover:text-white hover:bg-slate-800 rounded transition-colors"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="font-mono text-[11px] text-slate-300 px-1 min-w-[38px] text-center">
            {Math.round(zoom.scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => handleStepZoom(-0.45)}
            disabled={zoom.scale <= 1.01}
            title="Alejar zoom"
            className="p-1.5 text-slate-200 hover:text-white hover:bg-slate-800 rounded disabled:opacity-40 transition-colors"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {zoom.scale > 1.01 && (
            <button
              type="button"
              onClick={() => setZoom(DEFAULT_ZOOM)}
              title="Restablecer vista completa"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-amber-400 text-slate-950 rounded hover:bg-amber-300 transition-colors"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Ver todas</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Salir de pantalla completa' : 'Ver a pantalla completa'}
            className="p-1.5 text-amber-400 hover:text-amber-300 hover:bg-slate-800 rounded transition-colors border-l border-slate-700 ml-0.5 pl-2"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Hint pill when unzoomed */}
        {mode === 'view' && !editingZoneId && zoom.scale <= 1.01 && zones.length > 0 && (
          <div className="absolute bottom-3 left-3 z-30 pointer-events-none px-2.5 py-1 rounded bg-slate-950/75 text-[11px] text-slate-200 border border-slate-700/80">
            Doble clic en una zona para ampliar · Arrastre un globo para cambiarlo de zona
          </div>
        )}

        {/* Inner Transformed Stage (0..100% coordinate reference) */}
        <div
          ref={stageRef}
          onClick={handleCanvasClick}
          onDoubleClick={handleCanvasDoubleClick}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            setHoverPoint(null);
          }}
          style={{
            transform: `translate(${zoom.tx}%, ${zoom.ty}%) scale(${zoom.scale})`,
            transformOrigin: '0 0',
          }}
          className={`relative w-full transition-transform duration-300 ease-out ${
            isFullscreen ? 'max-h-full' : ''
          } ${
            mode === 'draw_zone' || mode === 'place_worker'
              ? 'cursor-crosshair'
              : draggingWorkerId !== null || draggingVertex !== null
                ? 'cursor-grabbing'
                : 'cursor-default'
          }`}
        >
          {/* Base Site Photo */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoUrl}
            alt={`Plano del centro ${selectedCenter}`}
            draggable={false}
            className={`block w-full h-auto object-contain pointer-events-none ${
              isFullscreen ? 'max-h-[calc(100vh-170px)]' : 'max-h-[620px]'
            }`}
          />

          {/* SVG Perimeters Overlay (0..100 normalized coordinate system) */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {zones
              .filter((z) => z.id !== redrawingZoneId)
              .map((zone) => {
                const isHighlighted =
                  dragHoverZoneId === zone.id ||
                  editingZoneId === zone.id ||
                  zoom.focusedZoneId === zone.id;
                const pointsStr = zone.points.map((p) => `${p.x},${p.y}`).join(' ');
                return (
                  <g key={zone.id}>
                    <polygon
                      points={pointsStr}
                      fill={zone.color}
                      fillOpacity={isHighlighted ? 0.34 : 0.2}
                      stroke={zone.color}
                      strokeWidth={isHighlighted ? 0.65 : 0.45}
                      strokeDasharray={editingZoneId === zone.id ? '1.2 0.8' : undefined}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })}

            {canEditZones && mode === 'draw_zone' && draftPoints.length > 0 && (
              <g>
                {draftPoints.length >= 3 && (
                  <polygon
                    points={[...draftPoints, ...(hoverPoint ? [hoverPoint] : [])]
                      .map((p) => `${p.x},${p.y}`)
                      .join(' ')}
                    fill={draftColor}
                    fillOpacity={0.22}
                    stroke="none"
                  />
                )}
                <polyline
                  points={[...draftPoints, ...(hoverPoint ? [hoverPoint] : [])]
                    .map((p) => `${p.x},${p.y}`)
                    .join(' ')}
                  fill="none"
                  stroke={draftColor}
                  strokeWidth={0.65}
                  vectorEffect="non-scaling-stroke"
                />
                {draftPoints.length >= 2 && (
                  <line
                    x1={(hoverPoint ?? draftPoints[draftPoints.length - 1]).x}
                    y1={(hoverPoint ?? draftPoints[draftPoints.length - 1]).y}
                    x2={draftPoints[0].x}
                    y2={draftPoints[0].y}
                    stroke={draftColor}
                    strokeWidth={0.45}
                    strokeDasharray="1.4 1.0"
                    strokeOpacity={0.8}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </g>
            )}
          </svg>

          {/* Zone Perimeter Labels */}
          {zones
            .filter((z) => z.id !== redrawingZoneId)
            .map((zone) => {
              const center = getPolygonCentroid(zone.points);
              const count = workersCountByZone.get(zone.id) ?? 0;
              const isEditing = editingZoneId === zone.id;
              const isFocused = zoom.focusedZoneId === zone.id;
              return (
                <button
                  key={`label-${zone.id}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (mode !== 'view') return;
                    if (canEditZones) {
                      setEditingZoneId(isEditing ? null : zone.id);
                      setSelectedVertexIndex(null);
                    } else {
                      handleFocusZone(zone);
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (mode !== 'view' || editingZoneId) return;
                    handleFocusZone(zone);
                  }}
                  title={
                    canEditZones
                      ? 'Clic para editar poligonal · Doble clic para hacer zoom'
                      : 'Clic o doble clic para ampliar esta zona'
                  }
                  style={{ left: `${center.x}%`, top: `${center.y}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 z-10 ${
                    mode === 'view' ? 'cursor-pointer' : 'pointer-events-none'
                  }`}
                >
                  <div
                    style={{
                      borderColor: zone.color,
                      transform: `scale(${uiCounterScale})`,
                    }}
                    className={`px-2 py-0.5 rounded backdrop-blur-[2px] border text-[11px] font-semibold shadow-sm whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                      isEditing || isFocused
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-950/80 text-white hover:bg-slate-900'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: zone.color }}
                    />
                    <span>{zone.zone_name}</span>
                    {count > 0 && (
                      <span
                        className={`px-1 py-0 rounded font-mono text-[10px] ${
                          isEditing || isFocused
                            ? 'bg-slate-950/15 text-slate-950'
                            : 'bg-white/15 text-amber-300'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

          {/* Admin-only: Numbered Draft Vertices while Drawing */}
          {canEditZones &&
            mode === 'draw_zone' &&
            draftPoints.map((pt, idx) => {
              const isClosableFirst = idx === 0 && draftPoints.length >= 3;
              return (
                <button
                  key={`draft-${idx}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isClosableFirst) {
                      finishDrawingZone();
                    }
                  }}
                  style={{
                    left: `${pt.x}%`,
                    top: `${pt.y}%`,
                    borderColor: isClosableFirst ? '#10b981' : draftColor,
                    transform: `translate(-50%, -50%) scale(${uiCounterScale})`,
                  }}
                  title={
                    isClosableFirst
                      ? 'Clic aquí para cerrar la poligonal'
                      : `Vértice ${idx + 1}`
                  }
                  className={`absolute z-20 rounded-full border-2 shadow flex items-center justify-center font-mono text-[9px] font-bold transition-transform ${
                    isClosableFirst
                      ? 'h-6 w-6 bg-emerald-500 text-white ring-4 ring-emerald-400/50 cursor-pointer'
                      : 'h-5 w-5 bg-white text-slate-900 pointer-events-none'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}

          {/* Admin-only: Editable Midpoint '+' Handles & Numbered Vertex Handles */}
          {canEditZones && editingZone && (
            <>
              {editingZone.points.map((pt, idx) => {
                const nextPt = editingZone.points[(idx + 1) % editingZone.points.length];
                const mid: MapPoint = {
                  x: Math.round(((pt.x + nextPt.x) / 2) * 100) / 100,
                  y: Math.round(((pt.y + nextPt.y) / 2) * 100) / 100,
                };
                return (
                  <div
                    key={`mid-${editingZone.id}-${idx}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      handleInsertVertexOnEdge(
                        editingZone.id,
                        idx,
                        mid,
                        e.pointerId,
                        e.currentTarget,
                      );
                    }}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      left: `${mid.x}%`,
                      top: `${mid.y}%`,
                      transform: `translate(-50%, -50%) scale(${uiCounterScale})`,
                    }}
                    title="Pulse o arrastre para insertar un nuevo vértice en este lado"
                    className="absolute z-20 h-4 w-4 rounded-full bg-slate-900/90 text-amber-300 border border-white shadow flex items-center justify-center text-[11px] font-bold leading-none cursor-copy hover:bg-amber-400 hover:text-slate-950"
                  >
                    +
                  </div>
                );
              })}

              {editingZone.points.map((pt, idx) => {
                const isSelectedVertex = selectedVertexIndex === idx;
                return (
                  <div
                    key={`edit-v-${editingZone.id}-${idx}`}
                    onPointerDown={(e) => {
                      if (e.button === 2) return;
                      e.stopPropagation();
                      hasDraggedRef.current = false;
                      setSelectedVertexIndex(idx);
                      setDraggingVertex({
                        zoneId: editingZone.id,
                        pointIndex: idx,
                      });
                      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedVertexIndex(idx);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleDeleteVertex(editingZone.id, idx);
                    }}
                    style={{
                      left: `${pt.x}%`,
                      top: `${pt.y}%`,
                      borderColor: editingZone.color,
                      transform: `translate(-50%, -50%) scale(${uiCounterScale})`,
                    }}
                    title={`Vértice ${idx + 1} · Arrastre para mover · Clic derecho para eliminar`}
                    className={`absolute z-30 h-5 w-5 rounded-full border-2 shadow-md flex items-center justify-center font-mono text-[9px] font-bold cursor-move ${
                      isSelectedVertex
                        ? 'bg-slate-900 text-amber-300 ring-2 ring-amber-400'
                        : 'bg-white text-slate-900'
                    }`}
                  >
                    {idx + 1}
                  </div>
                );
              })}
            </>
          )}

          {/* Worker Balloons ("Globos") — always visible, draggable across zones even zoomed or fullscreen! */}
          {renderedBalloons.map((b) => {
            const isSelected = selectedWorkerId === b.worker.id;
            const isDragging = draggingWorkerId === b.worker.id;
            const statusRing =
              b.log?.status === 'en_jornada'
                ? 'border-emerald-400 bg-emerald-600'
                : b.log?.status === 'incidencia'
                  ? 'border-amber-400 bg-amber-600'
                  : b.log?.status === 'completado'
                    ? 'border-sky-300 bg-sky-700'
                    : 'border-violet-300 bg-violet-700';

            const tipColor =
              b.log?.status === 'en_jornada'
                ? 'border-t-emerald-400'
                : b.log?.status === 'incidencia'
                  ? 'border-t-amber-400'
                  : b.log?.status === 'completado'
                    ? 'border-t-sky-300'
                    : 'border-t-violet-300';

            return (
              <div
                key={`balloon-${b.worker.id}`}
                style={{
                  left: `${b.x}%`,
                  top: `${b.y}%`,
                  transform: `translate(-50%, -100%) scale(${uiCounterScale * (isDragging ? 1.12 : isSelected ? 1.06 : 1)})`,
                  transformOrigin: '50% 100%',
                }}
                onPointerDown={(e) => {
                  if (!canEditPins || mode !== 'view' || editingZoneId) return;
                  e.stopPropagation();
                  hasDraggedRef.current = false;
                  setDraggingWorkerId(b.worker.id);
                  (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (mode !== 'view') return;
                  if (justDraggedRef.current) {
                    justDraggedRef.current = false;
                    return;
                  }
                  setSelectedWorkerId((prev) =>
                    prev === b.worker.id ? null : b.worker.id,
                  );
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                className={`absolute select-none ${
                  isDragging
                    ? 'z-40 cursor-grabbing'
                    : isSelected
                      ? 'z-30 cursor-grab'
                      : 'z-20 hover:z-30 cursor-grab'
                }`}
              >
                <div className="flex flex-col items-center">
                  <div
                    className={`mb-1 px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap shadow-md border ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                        : 'bg-slate-950/90 text-white border-slate-700'
                    }`}
                  >
                    {getShortName(b.worker.full_name)}
                  </div>

                  <div
                    className={`relative h-10 w-10 rounded-full border-[3px] shadow-lg overflow-hidden flex items-center justify-center text-white font-bold text-xs ${statusRing}`}
                  >
                    {b.worker.photo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={b.worker.photo_url}
                        alt={b.worker.full_name}
                        draggable={false}
                        className="h-full w-full object-cover pointer-events-none"
                      />
                    ) : (
                      <span>{getInitials(b.worker.full_name)}</span>
                    )}
                    {b.log?.status === 'en_jornada' && (
                      <span
                        className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 border-2 border-slate-900"
                        title="En jornada activa"
                      />
                    )}
                  </div>

                  <div
                    className={`w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[9px] -mt-[1px] drop-shadow ${tipColor}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Worker Balloon Inspector Card (includes quick "Mover a zona" switcher!) */}
      {selectedBalloon && (
        <div className="bg-white border border-slate-200 rounded-lg p-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-10 w-10 rounded-full bg-slate-900 text-amber-400 font-bold text-xs flex items-center justify-center overflow-hidden shrink-0 border-2 border-amber-400">
              {selectedBalloon.worker.photo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selectedBalloon.worker.photo_url}
                  alt={selectedBalloon.worker.full_name}
                  className="h-full w-full object-cover"
                />
              ) : (
                getInitials(selectedBalloon.worker.full_name)
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-semibold text-slate-900">
                  {selectedBalloon.worker.full_name}
                </h4>
                <span className="font-mono text-xs text-slate-500">
                  {selectedBalloon.worker.employee_code}
                </span>
                <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                  {getWorkerRoleLabel(
                    selectedBalloon.log?.role_performed ?? selectedBalloon.worker.role_type,
                    configuredRoles,
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  <span>
                    Zona actual:{' '}
                    <strong className="text-slate-900">
                      {selectedBalloon.zoneName ?? 'Fuera de perímetro'}
                    </strong>
                  </span>
                </span>
                {selectedBalloon.log ? (
                  <>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {selectedBalloon.log.clock_in} –{' '}
                      {selectedBalloon.log.clock_out ?? 'En curso'}
                    </span>
                    {selectedBalloon.log.used_equipment && (
                      <span className="inline-flex items-center gap-1">
                        <Truck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        {selectedBalloon.log.used_equipment}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-slate-500">
                    Colocado manualmente (sin fichaje en esta fecha)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {zones.length > 0 && (
              <select
                value={selectedBalloon.zoneId ?? ''}
                onChange={(e) => {
                  const target = zones.find((z) => z.id === e.target.value);
                  if (target) handleMoveWorkerToZone(selectedBalloon.worker.id, target);
                }}
                aria-label="Mover globo a otra zona"
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md text-slate-800 font-medium"
              >
                <option value="">Mover a zona...</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.zone_name}
                  </option>
                ))}
              </select>
            )}
            {selectedBalloon.log &&
              selectedBalloon.zoneName &&
              normalizeZoneKey(selectedBalloon.log.work_zone) !==
                normalizeZoneKey(selectedBalloon.zoneName) && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    handleSyncShiftZone(selectedBalloon.log!, selectedBalloon.zoneName!)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Asignar zona en fichaje</span>
                </button>
              )}
            {selectedBalloon.isManualPin && (
              <button
                type="button"
                onClick={() => handleRemoveWorkerPin(selectedBalloon.worker.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 bg-red-50 rounded-md hover:bg-red-100"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Quitar globo</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedWorkerId(null)}
              className="p-1.5 text-slate-400 hover:text-slate-700"
              aria-label="Cerrar detalle"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Legend Footer */}
      {!isFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              En jornada activa
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-600" />
              Jornada completada
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              Incidencia
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-violet-600" />
              Globo manual
            </span>
          </div>
          <span>Doble clic en zona para zoom · Arrastre globos entre zonas</span>
        </div>
      )}
    </div>
  );

  const sidebarContent = (
    <div
      className={`divide-y divide-slate-200 flex flex-col bg-white ${
        isFullscreen ? 'h-full overflow-y-auto' : ''
      }`}
    >
      {/* Drawn Zones Panel */}
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 flex items-center gap-1.5">
            <Layers className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span>Zonas de Trabajo ({zones.length})</span>
          </h3>
          <div className="flex items-center gap-1.5 shrink-0">
            {canEditZones ? (
              <button
                type="button"
                disabled={!photoUrl}
                onClick={startNewZoneDraw}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-50 transition-colors shrink-0"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>Añadir Zona</span>
              </button>
            ) : (
              <span className="text-[10px] font-medium text-slate-400">
                Edición en Admin
              </span>
            )}
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Ocultar panel hacia la derecha"
              aria-label="Ocultar panel hacia la derecha"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 text-[11px] font-medium transition-colors"
            >
              <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Ocultar</span>
            </button>
          </div>
        </div>

        {zones.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            {canEditZones
              ? 'Aún no hay zonas dibujadas. Pulse «Añadir Zona» y marque los vértices de la poligonal cerrada sobre la foto.'
              : 'Sin zonas configuradas todavía para este centro. El administrador puede trazarlas en Administración.'}
          </p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {zones.map((z) => {
              const count = workersCountByZone.get(z.id) ?? 0;
              const isEditing = canEditZones && editingZoneId === z.id;
              const isFocused = zoom.focusedZoneId === z.id && zoom.scale > 1.05;
              return (
                <div
                  key={z.id}
                  className={`p-2.5 rounded-md border text-xs transition-colors ${
                    isEditing
                      ? 'border-sky-400 bg-sky-50/70'
                      : isFocused
                        ? 'border-amber-400 bg-amber-50/70'
                        : 'border-slate-200 bg-slate-50/60 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleFocusZone(z)}
                      title="Clic para ampliar esta zona en el plano"
                      className="flex items-center gap-2 min-w-0 text-left flex-1"
                    >
                      <span
                        className="h-3 w-3 rounded-sm shrink-0 border border-black/10"
                        style={{ backgroundColor: z.color }}
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {z.zone_name}
                        </div>
                        {z.notes && !isEditing && (
                          <div className="text-[10px] text-slate-500 truncate">
                            {z.notes}
                          </div>
                        )}
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                        {count} op.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleFocusZone(z)}
                        title={isFocused ? 'Restablecer zoom' : 'Ampliar esta zona'}
                        className={`p-1 rounded transition-colors ${
                          isFocused
                            ? 'bg-amber-400 text-slate-950'
                            : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200/70'
                        }`}
                      >
                        <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {canEditZones && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setMode('view');
                              setRedrawingZoneId(null);
                              setEditingZoneId(isEditing ? null : z.id);
                              setSelectedVertexIndex(null);
                            }}
                            title="Editar nombre, notas, color y vértices"
                            className={`p-1 rounded transition-colors ${
                              isEditing
                                ? 'bg-sky-600 text-white'
                                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200/70'
                            }`}
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteZone(z.id)}
                            title="Eliminar zona"
                            className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-2.5 pt-2.5 border-t border-sky-200 space-y-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          Nombre de la zona
                        </label>
                        <input
                          value={z.zone_name}
                          onChange={(e) =>
                            updateZonesState(
                              zones.map((item) =>
                                item.id === z.id
                                  ? { ...item, zone_name: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          className="w-full px-2 py-1 text-xs bg-white border border-sky-300 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          Descripción / notas
                        </label>
                        <input
                          value={z.notes ?? ''}
                          onChange={(e) =>
                            updateZonesState(
                              zones.map((item) =>
                                item.id === z.id
                                  ? { ...item, notes: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Actividad, maquinaria o avisos..."
                          className="w-full px-2 py-1 text-xs bg-white border border-sky-300 rounded"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {ZONE_PALETTE.map((c) => (
                            <button
                              key={c.hex}
                              type="button"
                              title={c.label}
                              onClick={() => handleUpdateZoneMeta(z.id, { color: c.hex })}
                              className={`h-4 w-4 rounded-full border ${
                                z.color === c.hex
                                  ? 'border-slate-900 scale-110'
                                  : 'border-white'
                              }`}
                              style={{ backgroundColor: c.hex }}
                            />
                          ))}
                        </div>
                        <span className="text-[10px] font-mono text-sky-900">
                          {z.points.length} pts
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => startRedrawZone(z)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300"
                        >
                          <PenTool className="h-3 w-3" aria-hidden="true" />
                          <span>Redibujar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateZoneMeta(z.id, {
                              zone_name: z.zone_name,
                              notes: z.notes ?? '',
                            });
                            setEditingZoneId(null);
                            setSelectedVertexIndex(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <Save className="h-3 w-3" aria-hidden="true" />
                          <span>Guardar</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Workers Assigned in Shift Panel */}
      <div className="p-4 space-y-3 flex-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 flex items-center gap-1.5">
            <Users className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            <span>Personal en Jornada ({shiftWorkersList.length})</span>
          </h3>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={filterByCenterOnly}
              onChange={(e) => setFilterByCenterOnly(e.target.checked)}
              className="h-3.5 w-3.5 accent-amber-600 rounded"
            />
            <span>Solo este centro</span>
          </label>
        </div>

        {shiftWorkersList.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            No hay fichajes registrados el {formatDateEs(selectedDate)}. Puede colocar manualmente cualquier trabajador con «Colocar Globo Trabajador».
          </p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {shiftWorkersList.map(({ worker, log, placed }) => {
              const balloon = renderedBalloons.find((b) => b.worker.id === worker.id);
              return (
                <div
                  key={worker.id}
                  className={`p-2.5 rounded-md border text-xs flex items-center justify-between gap-2 transition-colors ${
                    selectedWorkerId === worker.id
                      ? 'border-amber-400 bg-amber-50/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div
                    className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                    onClick={() => {
                      if (placed) setSelectedWorkerId(worker.id);
                    }}
                  >
                    <div
                      className={`h-8 w-8 rounded-full flex items-center justify-center font-bold text-[11px] text-white shrink-0 overflow-hidden ${
                        log?.status === 'en_jornada'
                          ? 'bg-emerald-600'
                          : log?.status === 'incidencia'
                            ? 'bg-amber-600'
                            : 'bg-sky-700'
                      }`}
                    >
                      {worker.photo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={worker.photo_url}
                          alt={worker.full_name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        getInitials(worker.full_name)
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {worker.full_name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {balloon?.zoneName ?? log?.work_zone ?? 'Sin zona'} ·{' '}
                        <span className="font-mono">{log?.clock_in ?? '—'}</span>
                      </div>
                    </div>
                  </div>

                  {placed ? (
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                      <UserCheck className="h-3 w-3" aria-hidden="true" />
                      <span>En plano</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={!photoUrl}
                      onClick={() => handleQuickPlaceWorker(worker, log)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-50 shrink-0"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      <span>Colocar</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const actionBars = (
    <>
      {/* Mode & Action Toolbar */}
      <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMode('view');
              setDraftPoints([]);
              setHoverPoint(null);
              setRedrawingZoneId(null);
              setPlacingWorkerId(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              mode === 'view'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <MousePointer2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ver / Mover Globos</span>
          </button>

          {canEditZones && (
            <button
              type="button"
              disabled={!photoUrl}
              onClick={startNewZoneDraw}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors disabled:opacity-50 ${
                mode === 'draw_zone'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dibujar Poligonal de Zona</span>
            </button>
          )}

          {canEditPins && (
            <button
              type="button"
              disabled={!photoUrl}
              onClick={() => {
                setMode('place_worker');
                setDraftPoints([]);
                setRedrawingZoneId(null);
                setEditingZoneId(null);
                setSelectedVertexIndex(null);
                const firstUnplaced =
                  shiftWorkersList.find((w) => !w.placed)?.worker ??
                  shiftWorkersList[0]?.worker ??
                  data.workers[0];
                setPlacingWorkerId(firstUnplaced ? firstUnplaced.id : null);
                setErrorMsg('');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors disabled:opacity-50 ${
                mode === 'place_worker'
                  ? 'bg-emerald-600 text-white font-bold shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Colocar Globo Trabajador</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEditPins && photoUrl && shiftWorkersList.length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={handleAutoPlaceAllShiftWorkers}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-sky-600 text-white rounded-md hover:bg-sky-700 disabled:opacity-50 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Auto-colocar Jornada ({shiftWorkersList.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? 'Ocultar listado lateral hacia la derecha' : 'Desplegar listado lateral'}
            aria-label={sidebarOpen ? 'Ocultar listado lateral hacia la derecha' : 'Desplegar listado lateral'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white text-slate-700 border border-slate-300 rounded-md hover:bg-slate-100 transition-colors"
          >
            {sidebarOpen ? (
              <>
                <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ocultar listado</span>
              </>
            ) : (
              <>
                <PanelRightOpen className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                <span>Mostrar listado</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={!photoUrl}
            onClick={() => setIsFullscreen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-slate-900 text-amber-400 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Salir Pantalla Completa</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pantalla Completa</span>
              </>
            )}
          </button>
          {saving && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Guardando...</span>
            </span>
          )}
          {statusMsg && !saving && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{statusMsg}</span>
            </span>
          )}
        </div>
      </div>

      {/* Error banner */}
      {errorMsg && (
        <div className="px-5 py-2.5 bg-red-50 border-b border-red-200 text-xs text-red-700 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="p-0.5 text-red-500 hover:text-red-800"
            aria-label="Cerrar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Admin-only Active Drawing Controls Bar */}
      {canEditZones && mode === 'draw_zone' && (
        <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-amber-950">
                {redrawingZoneId
                  ? 'Redibujando poligonal cerrada:'
                  : 'Nueva poligonal cerrada:'}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 font-mono text-[11px] font-bold">
                {draftPoints.length} {draftPoints.length === 1 ? 'punto' : 'puntos'}
              </span>
              <span className="text-[11px] text-amber-900">
                Haga clic para añadir tantos vértices como necesite; cierre pulsando el punto <strong>1</strong>, doble clic o el botón verde.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={() => setDraftPoints((p) => p.slice(0, -1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-50"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Deshacer punto</span>
              </button>
              {draftPoints.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftPoints([])}
                  className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-600 rounded-md hover:bg-slate-50"
                >
                  Limpiar
                </button>
              )}
              <button
                type="button"
                disabled={draftPoints.length < 3}
                onClick={finishDrawingZone}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-emerald-600 text-white rounded-md hover:bg-emerald-700 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cerrar Poligonal ({draftPoints.length} pts)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftPoints([]);
                  setHoverPoint(null);
                  setRedrawingZoneId(null);
                  setMode('view');
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancelar
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-amber-200/80">
            {!redrawingZoneId && (
              <select
                value={draftZoneName}
                onChange={(e) => setDraftZoneName(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-md text-slate-800"
              >
                {workZonesCatalog.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            )}
            <input
              value={customZoneName}
              onChange={(e) => setCustomZoneName(e.target.value)}
              placeholder={
                redrawingZoneId ? 'Nombre de la zona' : 'O escriba nombre de nueva zona...'
              }
              className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-md w-52"
            />
            <input
              value={draftZoneNotes}
              onChange={(e) => setDraftZoneNotes(e.target.value)}
              placeholder="Descripción o notas de la zona (opcional)..."
              className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-md flex-1 min-w-[180px]"
            />
            <div className="flex items-center gap-1">
              {ZONE_PALETTE.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.label}
                  onClick={() => setDraftColor(c.hex)}
                  className={`h-5 w-5 rounded-full border-2 transition-transform ${
                    draftColor === c.hex
                      ? 'border-slate-900 scale-110'
                      : 'border-white shadow-xs'
                  }`}
                  style={{ backgroundColor: c.hex }}
                  aria-label={`Color ${c.label}`}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Admin-only Active Editing Zone Bar */}
      {canEditZones && mode === 'view' && editingZone && (
        <div className="px-5 py-3 bg-sky-50 border-b border-sky-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="h-3 w-3 rounded-sm shrink-0 border border-black/10"
              style={{ backgroundColor: editingZone.color }}
            />
            <span className="text-xs font-bold text-sky-950">
              Editando poligonal: «{editingZone.zone_name}»
            </span>
            <span className="px-2 py-0.5 rounded bg-sky-200/80 text-sky-950 font-mono text-[11px] font-bold">
              {editingZone.points.length} vértices
            </span>
            <span className="text-[11px] text-sky-900">
              Arrastre los vértices numerados · Pulse o arrastre los <strong>+</strong> de cada lado para añadir puntos · Clic derecho en un vértice para borrarlo.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {selectedVertexIndex !== null && editingZone.points.length > 3 && (
              <button
                type="button"
                onClick={() => handleDeleteVertex(editingZone.id, selectedVertexIndex)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-md hover:bg-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Eliminar vértice #{selectedVertexIndex + 1}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => startRedrawZone(editingZone)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300"
            >
              <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Redibujar poligonal</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingZoneId(null);
                setSelectedVertexIndex(null);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Terminar edición</span>
            </button>
          </div>
        </div>
      )}

      {/* Active Place Worker Controls Bar (allowed in BOTH normal and fullscreen, admin and non-admin) */}
      {mode === 'place_worker' && (
        <div className="px-5 py-3 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-bold text-emerald-950">
              Seleccione trabajador y haga clic sobre la foto para colocar su globo:
            </span>
            <select
              value={placingWorkerId ?? ''}
              onChange={(e) => setPlacingWorkerId(Number(e.target.value) || null)}
              className="px-3 py-1.5 text-xs bg-white border border-emerald-300 rounded-md text-slate-900 font-medium"
            >
              {shiftWorkersList.length > 0 && (
                <optgroup label={`En jornada (${formatDateEs(selectedDate)})`}>
                  {shiftWorkersList.map((item) => (
                    <option key={item.worker.id} value={item.worker.id}>
                      {item.worker.full_name} ({item.worker.employee_code}) ·{' '}
                      {item.log?.work_zone ?? 'Sin zona'}
                    </option>
                  ))}
                </optgroup>
              )}
              {otherActiveWorkers.length > 0 && (
                <optgroup label="Resto de plantilla activa">
                  {otherActiveWorkers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.full_name} ({w.employee_code})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              setMode('view');
              setPlacingWorkerId(null);
            }}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
          >
            Finalizar colocación
          </button>
        </div>
      )}
    </>
  );

  const headerActionButtons = (
    <>
      <select
        value={selectedCenter}
        onChange={(e) => handleSelectCenter(e.target.value)}
        aria-label="Centro de trabajo"
        className="px-3 py-2 text-xs font-medium bg-slate-800 border border-slate-700 text-white rounded-md"
      >
        {workCenters.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>

      <input
        type="date"
        value={selectedDate}
        onChange={(e) => setSelectedDate(e.target.value)}
        aria-label="Fecha de jornada"
        className="px-3 py-2 text-xs font-mono bg-slate-800 border border-slate-700 text-white rounded-md"
      />

      {canEditZones && (
        <>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 cursor-pointer shadow-xs transition-colors whitespace-nowrap">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{photoUrl ? 'Cambiar Foto' : 'Subir Foto Centro'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={() => {
              setPhotoUrlDraft(photoUrl.startsWith('data:') ? '' : photoUrl);
              setShowPhotoUrlInput((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 text-slate-200 border border-slate-700 rounded-md hover:bg-slate-700 transition-colors whitespace-nowrap"
          >
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>URL Foto</span>
          </button>
        </>
      )}
    </>
  );

  const headerControls = (
    <div className="bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 px-5 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-white">
      <div>
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <MapPin className="h-5 w-5 text-amber-400" aria-hidden="true" />
          <span>
            {canEditZones
              ? 'Editor de Plano y Zonas de Trabajo'
              : 'Plano de Zonas de Trabajo y Globos de Personal'}
          </span>
        </h2>
        <p className="text-xs text-slate-300 mt-0.5">
          {canEditZones
            ? 'Suba la fotografía del centro, trace poligonales multipunto de zonas y gestione el personal en jornada'
            : 'Haga doble clic en cualquier zona para ampliar, visualice a pantalla completa y coloque o mueva globos entre zonas'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">{headerActionButtons}</div>
    </div>
  );

  // Fullscreen Studio Overlay (supports placing/moving balloons between zones & double-click zone zoom)
  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col">
        {headerControls}
        {canEditZones && showPhotoUrlInput && (
          <form
            onSubmit={handleApplyPhotoUrl}
            className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <input
              value={photoUrlDraft}
              onChange={(e) => setPhotoUrlDraft(e.target.value)}
              placeholder="Pegue URL de imagen (https://... o /images/quarry_aerial_center.jpg)"
              className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800"
              >
                Aplicar URL
              </button>
              <button
                type="button"
                onClick={() => setShowPhotoUrlInput(false)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 rounded-md bg-white hover:bg-slate-100"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}
        {actionBars}
        <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          <div className="flex-1 min-w-0 p-3 bg-slate-900 flex flex-col min-h-0 overflow-hidden transition-all duration-300">
            {mapViewportContent}
          </div>
          <div
            aria-hidden={!sidebarOpen}
            className={`min-h-0 overflow-y-auto bg-white transition-all duration-300 ease-out shrink-0 ${
              sidebarOpen
                ? 'w-full lg:w-[340px] xl:w-[380px] border-t lg:border-t-0 lg:border-l border-slate-800 translate-x-0 opacity-100'
                : 'h-0 lg:h-auto w-full lg:w-0 overflow-hidden border-0 translate-x-full opacity-0 pointer-events-none'
            }`}
          >
            {sidebarContent}
          </div>
          {!sidebarOpen && (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              title="Desplegar panel de zonas y personal"
              aria-label="Desplegar panel de zonas y personal"
              className="absolute top-4 right-0 z-30 inline-flex items-center gap-1.5 pl-3 pr-2.5 py-2 rounded-l-md bg-slate-900/95 hover:bg-slate-800 text-white border border-r-0 border-amber-400/70 shadow-lg text-xs font-semibold transition-all"
            >
              <PanelRightOpen className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Zonas y Personal ({zones.length})</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <CollapsibleSection
        title={
          canEditZones
            ? 'Editor de Plano y Zonas de Trabajo'
            : 'Plano de Zonas de Trabajo y Globos de Personal'
        }
        subtitle={
          canEditZones
            ? 'Suba la fotografía del centro, trace poligonales multipunto de zonas y gestione el personal en jornada'
            : 'Haga doble clic en cualquier zona para ampliar, visualice a pantalla completa y coloque o mueva globos entre zonas'
        }
        icon={<MapPin className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        headerActions={headerActionButtons}
        defaultOpen={false}
      >

        {canEditZones && showPhotoUrlInput && (
          <form
            onSubmit={handleApplyPhotoUrl}
            className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <input
              value={photoUrlDraft}
              onChange={(e) => setPhotoUrlDraft(e.target.value)}
              placeholder="Pegue URL de imagen (https://... o /images/quarry_aerial_center.jpg)"
              className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white font-mono"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800"
              >
                Aplicar URL
              </button>
              <button
                type="button"
                onClick={() => setShowPhotoUrlInput(false)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 rounded-md bg-white hover:bg-slate-100"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        {actionBars}

        <div className="relative flex flex-col xl:flex-row overflow-hidden">
          <div
            className={`flex-1 min-w-0 p-4 sm:p-5 bg-slate-100/80 transition-all duration-300 ${
              sidebarOpen ? 'border-b xl:border-b-0 xl:border-r border-slate-200' : ''
            }`}
          >
            {mapViewportContent}
          </div>
          <div
            aria-hidden={!sidebarOpen}
            className={`bg-white transition-all duration-300 ease-out shrink-0 ${
              sidebarOpen
                ? 'w-full xl:w-[360px] 2xl:w-[400px] translate-x-0 opacity-100'
                : 'h-0 xl:h-auto w-full xl:w-0 overflow-hidden translate-x-full opacity-0 pointer-events-none'
            }`}
          >
            {sidebarContent}
          </div>
          {!sidebarOpen && (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              title="Desplegar panel de zonas y personal"
              aria-label="Desplegar panel de zonas y personal"
              className="absolute top-5 right-0 z-30 inline-flex items-center gap-1.5 pl-3 pr-2.5 py-2 rounded-l-md bg-slate-900/95 hover:bg-slate-800 text-white border border-r-0 border-amber-400/70 shadow-lg text-xs font-semibold transition-all"
            >
              <PanelRightOpen className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Zonas y Personal ({zones.length})</span>
            </button>
          )}
        </div>
      </CollapsibleSection>
    </div>
  );
}
