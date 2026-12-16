'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Grid2x2,
  ImagePlus,
  Layers,
  Lock,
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
  Square,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ErpSnapshot,
  MapPoint,
  Stockpile,
  StockpileMapPolygon,
  StockpileZoneMapConfig,
} from '@/lib/types';
import { erpFetch } from '@/lib/client-auth';
import { formatNumber } from '@/lib/format';
import { CollapsibleSection } from '@/components/CollapsibleSection';

const STOCKPILE_COLORS = [
  { hex: '#f59e0b', label: 'Ámbar' },
  { hex: '#0ea5e9', label: 'Azul' },
  { hex: '#10b981', label: 'Esmeralda' },
  { hex: '#8b5cf6', label: 'Violeta' },
  { hex: '#ef4444', label: 'Rojo' },
  { hex: '#ec4899', label: 'Rosa' },
  { hex: '#14b8a6', label: 'Turquesa' },
  { hex: '#f97316', label: 'Naranja' },
  { hex: '#84cc16', label: 'Lima' },
  { hex: '#6366f1', label: 'Índigo' },
] as const;

type EditorMode = 'view' | 'draw_polygon';
type ViewScope = 'single' | 'all';

interface ZoomState {
  scale: number;
  tx: number;
  ty: number;
  focusedPolygonId: string | null;
}

const DEFAULT_ZOOM: ZoomState = {
  scale: 1,
  tx: 0,
  ty: 0,
  focusedPolygonId: null,
};

function computeZoomForPoints(points: MapPoint[], polygonId: string): ZoomState {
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
  const spanX = Math.max(14, (maxX - minX) * 1.38);
  const spanY = Math.max(14, (maxY - minY) * 1.38);
  const scale =
    Math.round(Math.min(4.0, Math.max(1.6, Math.min(100 / spanX, 100 / spanY))) * 100) /
    100;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const tx = Math.min(0, Math.max(100 - 100 * scale, 50 - cx * scale));
  const ty = Math.min(0, Math.max(100 - 100 * scale, 50 - cy * scale));
  return { scale, tx, ty, focusedPolygonId: polygonId };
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
    x: Math.max(6, Math.min(94, cx / (6 * area))),
    y: Math.max(8, Math.min(92, cy / (6 * area))),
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

let spPolyIdCounter = 0;
function createStockpilePolygonId(): string {
  spPolyIdCounter += 1;
  return `sp-poly-${Date.now()}-${spPolyIdCounter}`;
}

export function StockpileZoneMapBoard({
  data,
  onRefresh,
  canEditZones = false,
  initialZoneName,
}: {
  data: ErpSnapshot;
  onRefresh: () => Promise<void>;
  canEditZones?: boolean;
  initialZoneName?: string;
}) {
  const stockpileZones = useMemo(() => {
    const configured = data.settings?.inventory?.stockpile_zones ?? [];
    const mapped = (data.settings?.inventory?.stockpile_zone_maps ?? []).map(
      (m) => m.stockpile_zone,
    );
    const list = Array.from(new Set([...configured, ...mapped].filter(Boolean)));
    return list.length > 0 ? list : ['Explanada Norte · Áridos Gruesos'];
  }, [data.settings?.inventory?.stockpile_zones, data.settings?.inventory?.stockpile_zone_maps]);

  const stockpileById = useMemo(() => {
    const map = new Map<number, Stockpile>();
    for (const sp of data.stockpiles) {
      map.set(sp.id, sp);
    }
    return map;
  }, [data.stockpiles]);

  const [selectedZone, setSelectedZone] = useState<string>(
    initialZoneName && stockpileZones.includes(initialZoneName)
      ? initialZoneName
      : stockpileZones[0],
  );
  const [viewScope, setViewScope] = useState<ViewScope>(canEditZones ? 'single' : 'single');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  function getSavedMapForZone(zoneName: string): StockpileZoneMapConfig {
    const allMaps = data.settings?.inventory?.stockpile_zone_maps ?? [];
    const found = allMaps.find((m) => m.stockpile_zone === zoneName);
    if (found) return found;
    return {
      stockpile_zone: zoneName,
      photo_url: '',
      polygons: [],
    };
  }

  const initialMap = getSavedMapForZone(selectedZone);
  const [photoUrl, setPhotoUrl] = useState<string>(initialMap.photo_url);
  const [polygons, setPolygons] = useState<StockpileMapPolygon[]>(initialMap.polygons);

  const [mode, setMode] = useState<EditorMode>('view');
  const [draftPoints, setDraftPoints] = useState<MapPoint[]>([]);
  const [hoverPoint, setHoverPoint] = useState<MapPoint | null>(null);
  const [draftStockpileId, setDraftStockpileId] = useState<number>(
    data.stockpiles[0]?.id ?? 0,
  );
  const [draftColor, setDraftColor] = useState<string>(STOCKPILE_COLORS[0].hex);
  const [draftNotes, setDraftNotes] = useState<string>('');
  const [redrawingPolyId, setRedrawingPolyId] = useState<string | null>(null);

  const [editingPolyId, setEditingPolyId] = useState<string | null>(null);
  const [selectedVertexIndex, setSelectedVertexIndex] = useState<number | null>(null);
  const [draggingVertex, setDraggingVertex] = useState<{
    polyId: string;
    pointIndex: number;
  } | null>(null);

  const [selectedPolyId, setSelectedPolyId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<ZoomState>(DEFAULT_ZOOM);

  const [showPhotoUrlInput, setShowPhotoUrlInput] = useState(false);
  const [photoUrlDraft, setPhotoUrlDraft] = useState('');

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const stageRef = useRef<HTMLDivElement | null>(null);
  const hasDraggedRef = useRef(false);
  const justDraggedRef = useRef(false);
  const latestPolygonsRef = useRef<StockpileMapPolygon[]>(polygons);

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

  function updatePolygonsState(next: StockpileMapPolygon[]) {
    latestPolygonsRef.current = next;
    setPolygons(next);
  }

  function handleSelectZone(nextZone: string, focusPolygon?: StockpileMapPolygon) {
    setSelectedZone(nextZone);
    const nextConfig = getSavedMapForZone(nextZone);
    setPhotoUrl(nextConfig.photo_url);
    updatePolygonsState(nextConfig.polygons);
    setViewScope('single');
    setDraftPoints([]);
    setHoverPoint(null);
    setRedrawingPolyId(null);
    setEditingPolyId(null);
    setSelectedVertexIndex(null);
    setMode('view');
    setErrorMsg('');
    if (focusPolygon) {
      setSelectedPolyId(focusPolygon.id);
      setZoom(computeZoomForPoints(focusPolygon.points, focusPolygon.id));
    } else {
      setSelectedPolyId(null);
      setZoom(DEFAULT_ZOOM);
    }
  }

  function startNewPolygonDraw() {
    if (!canEditZones) return;
    setViewScope('single');
    setMode('draw_polygon');
    setRedrawingPolyId(null);
    setDraftPoints([]);
    setHoverPoint(null);
    // Pick first stockpile not yet placed in this zone if available
    const usedIds = new Set(polygons.map((p) => p.stockpile_id));
    const suggested =
      data.stockpiles.find((s) => !usedIds.has(s.id)) ?? data.stockpiles[0];
    setDraftStockpileId(suggested?.id ?? 0);
    setDraftColor(STOCKPILE_COLORS[polygons.length % STOCKPILE_COLORS.length].hex);
    setDraftNotes('');
    setEditingPolyId(null);
    setSelectedVertexIndex(null);
    setSelectedPolyId(null);
    setErrorMsg('');
  }

  function startRedrawPolygon(poly: StockpileMapPolygon) {
    if (!canEditZones) return;
    setViewScope('single');
    setMode('draw_polygon');
    setRedrawingPolyId(poly.id);
    setDraftPoints([]);
    setHoverPoint(null);
    setDraftStockpileId(poly.stockpile_id);
    setDraftColor(poly.color);
    setDraftNotes(poly.notes ?? '');
    setEditingPolyId(null);
    setSelectedVertexIndex(null);
    setErrorMsg('');
  }

  function handleFocusPolygon(poly: StockpileMapPolygon) {
    setSelectedPolyId(poly.id);
    if (zoom.focusedPolygonId === poly.id && zoom.scale > 1.05) {
      setZoom(DEFAULT_ZOOM);
    } else {
      setZoom(computeZoomForPoints(poly.points, poly.id));
    }
  }

  function handleStepZoom(delta: number) {
    setZoom((prev) => {
      const nextScale =
        Math.round(Math.max(1, Math.min(4.0, prev.scale + delta)) * 100) / 100;
      if (nextScale <= 1.01) return DEFAULT_ZOOM;
      const centerX = prev.scale > 1 ? (50 - prev.tx) / prev.scale : 50;
      const centerY = prev.scale > 1 ? (50 - prev.ty) / prev.scale : 50;
      const tx = Math.min(0, Math.max(100 - 100 * nextScale, 50 - centerX * nextScale));
      const ty = Math.min(0, Math.max(100 - 100 * nextScale, 50 - centerY * nextScale));
      return { scale: nextScale, tx, ty, focusedPolygonId: prev.focusedPolygonId };
    });
  }

  async function persistStockpileMap(
    nextPhotoUrl: string,
    nextPolygons: StockpileMapPolygon[],
    successText?: string,
  ) {
    if (!canEditZones) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await erpFetch('/api/erp/stockpile-zone-maps', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stockpile_zone: selectedZone,
          photo_url: nextPhotoUrl,
          polygons: nextPolygons,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No se pudo guardar el plano de acopios.');
      if (successText) {
        setStatusMsg(successText);
        setTimeout(() => setStatusMsg(''), 3500);
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar plano de acopios.');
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
          void persistStockpileMap(
            dataUrl,
            polygons,
            'Fotografía de la zona de acopio actualizada.',
          );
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
    void persistStockpileMap(
      trimmed,
      polygons,
      'Fotografía de la zona de acopio actualizada.',
    );
  }

  function handleLoadSamplePhoto() {
    if (!canEditZones) return;
    const sampleUrl = '/images/quarry_stockpile_yard.jpg';
    setPhotoUrl(sampleUrl);
    void persistStockpileMap(
      sampleUrl,
      polygons,
      'Vista aérea de parque de acopios cargada.',
    );
  }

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

  function handleCanvasClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!photoUrl) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;

    if (canEditZones && mode === 'draw_polygon') {
      if (draftPoints.length >= 3) {
        const first = draftPoints[0];
        if (Math.hypot(pt.x - first.x, pt.y - first.y) < 2.6) {
          finishDrawingPolygon();
          return;
        }
      }
      if (draftPoints.length > 0) {
        const prev = draftPoints[draftPoints.length - 1];
        if (Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.7) return;
      }
      setDraftPoints((prev) => [...prev, pt]);
      return;
    }

    if (mode === 'view' && !draggingVertex) {
      if (justDraggedRef.current) {
        justDraggedRef.current = false;
        return;
      }
      const clickedPoly = polygons.find((p) => pointInPolygon(pt, p.points));
      setSelectedPolyId(clickedPoly ? clickedPoly.id : null);
      setSelectedVertexIndex(null);
    }
  }

  function handleCanvasDoubleClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!photoUrl) return;
    if (canEditZones && mode === 'draw_polygon' && draftPoints.length >= 3) {
      e.preventDefault();
      finishDrawingPolygon();
      return;
    }

    if (mode === 'view' && !editingPolyId) {
      e.preventDefault();
      const pt = getRelativePoint(e.clientX, e.clientY);
      if (!pt) return;
      const clickedPoly = polygons.find((p) => pointInPolygon(pt, p.points));
      if (clickedPoly) {
        handleFocusPolygon(clickedPoly);
      } else if (zoom.scale > 1.05) {
        setZoom(DEFAULT_ZOOM);
      }
    }
  }

  function finishDrawingPolygon() {
    if (!canEditZones) return;
    if (draftPoints.length < 3) {
      setErrorMsg('Marque al menos 3 puntos para cerrar la poligonal del acopio.');
      return;
    }
    if (!draftStockpileId) {
      setErrorMsg('Seleccione un acopio para asignar a esta poligonal.');
      return;
    }

    const sp = stockpileById.get(draftStockpileId);
    const labelName = sp ? `${sp.code} · ${sp.material_name}` : `Acopio #${draftStockpileId}`;
    const cleanNotes = draftNotes.trim().slice(0, 240);

    let nextPolygons: StockpileMapPolygon[];
    let msg: string;

    if (redrawingPolyId) {
      nextPolygons = polygons.map((p) =>
        p.id === redrawingPolyId
          ? {
              ...p,
              stockpile_id: draftStockpileId,
              color: draftColor,
              points: draftPoints,
              notes: cleanNotes,
            }
          : p,
      );
      msg = `Poligonal de ${labelName} actualizada (${draftPoints.length} vértices).`;
    } else {
      const created: StockpileMapPolygon = {
        id: createStockpilePolygonId(),
        stockpile_id: draftStockpileId,
        color: draftColor,
        points: draftPoints,
        notes: cleanNotes,
      };
      nextPolygons = [...polygons, created];
      msg = `Acopio ${labelName} trazado (${draftPoints.length} vértices).`;
    }

    updatePolygonsState(nextPolygons);
    setDraftPoints([]);
    setHoverPoint(null);
    setDraftNotes('');
    setRedrawingPolyId(null);
    setMode('view');
    void persistStockpileMap(photoUrl, nextPolygons, msg);
  }

  function handleInsertVertexOnEdge(
    polyId: string,
    afterIndex: number,
    midpoint: MapPoint,
    pointerId: number,
    targetEl: HTMLDivElement,
  ) {
    if (!canEditZones) return;
    const target = polygons.find((p) => p.id === polyId);
    if (!target) return;
    const nextPoints = [
      ...target.points.slice(0, afterIndex + 1),
      midpoint,
      ...target.points.slice(afterIndex + 1),
    ];
    const nextPolygons = polygons.map((p) =>
      p.id === polyId ? { ...p, points: nextPoints } : p,
    );
    updatePolygonsState(nextPolygons);
    const newIndex = afterIndex + 1;
    setSelectedVertexIndex(newIndex);
    hasDraggedRef.current = true;
    setDraggingVertex({ polyId, pointIndex: newIndex });
    try {
      targetEl.setPointerCapture(pointerId);
    } catch {
      // Ignore if pointer capture unavailable
    }
  }

  function handleDeleteVertex(polyId: string, pointIndex: number) {
    if (!canEditZones) return;
    const target = polygons.find((p) => p.id === polyId);
    if (!target) return;
    if (target.points.length <= 3) {
      setErrorMsg('Una poligonal de acopio requiere al menos 3 vértices.');
      return;
    }
    const nextPoints = target.points.filter((_, idx) => idx !== pointIndex);
    const nextPolygons = polygons.map((p) =>
      p.id === polyId ? { ...p, points: nextPoints } : p,
    );
    updatePolygonsState(nextPolygons);
    setSelectedVertexIndex(null);
    void persistStockpileMap(
      photoUrl,
      nextPolygons,
      `Vértice eliminado (${nextPoints.length} vértices restantes).`,
    );
  }

  function handleDeletePolygon(polyId: string) {
    if (!canEditZones) return;
    const nextPolygons = polygons.filter((p) => p.id !== polyId);
    updatePolygonsState(nextPolygons);
    if (editingPolyId === polyId) {
      setEditingPolyId(null);
      setSelectedVertexIndex(null);
    }
    if (selectedPolyId === polyId) setSelectedPolyId(null);
    if (zoom.focusedPolygonId === polyId) setZoom(DEFAULT_ZOOM);
    void persistStockpileMap(photoUrl, nextPolygons, 'Poligonal de acopio eliminada.');
  }

  function handleUpdatePolygonMeta(
    polyId: string,
    patch: Partial<Pick<StockpileMapPolygon, 'stockpile_id' | 'color' | 'notes'>>,
  ) {
    if (!canEditZones) return;
    const nextPolygons = polygons.map((p) => (p.id === polyId ? { ...p, ...patch } : p));
    updatePolygonsState(nextPolygons);
    void persistStockpileMap(photoUrl, nextPolygons, 'Acopio actualizado en el plano.');
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;

    if (canEditZones && mode === 'draw_polygon') {
      setHoverPoint(pt);
    }

    if (canEditZones && draggingVertex) {
      hasDraggedRef.current = true;
      const nextPolygons = latestPolygonsRef.current.map((p) =>
        p.id === draggingVertex.polyId
          ? {
              ...p,
              points: p.points.map((v, idx) =>
                idx === draggingVertex.pointIndex ? pt : v,
              ),
            }
          : p,
      );
      updatePolygonsState(nextPolygons);
    }
  }

  function handlePointerUp() {
    if (canEditZones && draggingVertex) {
      const wasDragged = hasDraggedRef.current;
      setDraggingVertex(null);
      justDraggedRef.current = wasDragged;
      if (wasDragged) {
        void persistStockpileMap(
          photoUrl,
          latestPolygonsRef.current,
          'Poligonal del acopio actualizada.',
        );
      }
      hasDraggedRef.current = false;
    }
  }

  const editingPolygon = useMemo(
    () => (canEditZones && editingPolyId ? polygons.find((p) => p.id === editingPolyId) ?? null : null),
    [canEditZones, editingPolyId, polygons],
  );

  const selectedPolygon = useMemo(
    () => (selectedPolyId ? polygons.find((p) => p.id === selectedPolyId) ?? null : null),
    [selectedPolyId, polygons],
  );

  const selectedStockpile = selectedPolygon
    ? stockpileById.get(selectedPolygon.stockpile_id) ?? null
    : null;

  const focusedPolygon = useMemo(
    () => (zoom.focusedPolygonId ? polygons.find((p) => p.id === zoom.focusedPolygonId) ?? null : null),
    [zoom.focusedPolygonId, polygons],
  );

  const focusedStockpile = focusedPolygon
    ? stockpileById.get(focusedPolygon.stockpile_id) ?? null
    : null;

  const allZonesConfigs = useMemo<StockpileZoneMapConfig[]>(() => {
    const allMaps = data.settings?.inventory?.stockpile_zone_maps ?? [];
    return stockpileZones.map((zoneName) => {
      if (zoneName === selectedZone) {
        return {
          stockpile_zone: zoneName,
          photo_url: photoUrl,
          polygons,
        };
      }
      return (
        allMaps.find((m) => m.stockpile_zone === zoneName) ?? {
          stockpile_zone: zoneName,
          photo_url: '',
          polygons: [],
        }
      );
    });
  }, [stockpileZones, data.settings?.inventory?.stockpile_zone_maps, selectedZone, photoUrl, polygons]);

  const uiCounterScale = zoom.scale > 1 ? 1 / Math.pow(zoom.scale, 0.72) : 1;

  // Multi-zone grid view ("Todas las zonas a la vez" — works in normal & Fullscreen!)
  const allZonesGridContent = (
    <div
      className={`grid gap-4 ${
        isFullscreen
          ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-2 2xl:grid-cols-3 p-4 overflow-y-auto flex-1 min-h-0'
          : 'grid-cols-1 lg:grid-cols-2 p-4 sm:p-5 bg-slate-100/70'
      }`}
    >
      {allZonesConfigs.map((zoneCfg) => {
        const zoneTotalTons = zoneCfg.polygons.reduce((sum, p) => {
          const sp = stockpileById.get(p.stockpile_id);
          return sum + (sp?.current_tons ?? 0);
        }, 0);

        return (
          <div
            key={zoneCfg.stockpile_zone}
            className={`rounded-lg border overflow-hidden flex flex-col shadow-xs ${
              isFullscreen
                ? 'bg-slate-900 border-slate-700 text-white'
                : 'bg-white border-slate-200'
            }`}
          >
            {/* Card header */}
            <div className="bg-slate-900 border-l-4 border-amber-500 px-4 py-2.5 flex items-center justify-between gap-2 text-white">
              <div className="min-w-0">
                <h3 className="text-xs font-bold text-white truncate">
                  {zoneCfg.stockpile_zone}
                </h3>
                <p className="text-[11px] text-slate-300 font-mono">
                  {zoneCfg.polygons.length}{' '}
                  {zoneCfg.polygons.length === 1 ? 'acopio' : 'acopios'} ·{' '}
                  {formatNumber(zoneTotalTons, 0)} t
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSelectZone(zoneCfg.stockpile_zone)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold bg-amber-400 text-slate-950 rounded hover:bg-amber-300 transition-colors shrink-0"
              >
                <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ampliar zona</span>
              </button>
            </div>

            {/* Zone photo + colored stockpile polygons + labels */}
            {!zoneCfg.photo_url ? (
              <div
                className={`aspect-video flex flex-col items-center justify-center p-6 text-center ${
                  isFullscreen ? 'bg-slate-950/60 text-slate-400' : 'bg-slate-50 text-slate-500'
                }`}
              >
                <ImagePlus className="h-6 w-6 text-slate-400 mb-2" aria-hidden="true" />
                <p className="text-xs">Sin fotografía cargada para esta zona de acopio</p>
                {canEditZones && (
                  <button
                    type="button"
                    onClick={() => handleSelectZone(zoneCfg.stockpile_zone)}
                    className="mt-2.5 px-3 py-1.5 text-xs font-bold bg-amber-400 text-slate-950 rounded hover:bg-amber-300"
                  >
                    Configurar foto y acopios
                  </button>
                )}
              </div>
            ) : (
              <div
                onDoubleClick={() => handleSelectZone(zoneCfg.stockpile_zone)}
                title="Doble clic para ampliar esta zona de acopio"
                className="relative w-full overflow-hidden bg-slate-950 cursor-zoom-in"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={zoneCfg.photo_url}
                  alt={`Zona de acopio ${zoneCfg.stockpile_zone}`}
                  draggable={false}
                  className="block w-full h-auto max-h-[420px] object-contain pointer-events-none"
                />
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  {zoneCfg.polygons.map((poly) => (
                    <polygon
                      key={poly.id}
                      points={poly.points.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill={poly.color}
                      fillOpacity={0.28}
                      stroke={poly.color}
                      strokeWidth={0.55}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>

                {/* Stockpile Labels: Name + Material + Stock */}
                {zoneCfg.polygons.map((poly) => {
                  const sp = stockpileById.get(poly.stockpile_id);
                  if (!sp) return null;
                  const center = getPolygonCentroid(poly.points);
                  const isLow = sp.current_tons <= sp.min_alert_tons;
                  return (
                    <button
                      key={`all-lbl-${poly.id}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectZone(zoneCfg.stockpile_zone, poly);
                      }}
                      title={`Clic para ampliar ${sp.code} · ${sp.material_name}`}
                      style={{ left: `${center.x}%`, top: `${center.y}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-10 cursor-pointer hover:z-20"
                    >
                      <div
                        className="px-2 py-1 rounded bg-slate-950/90 border text-left shadow-md backdrop-blur-[2px] hover:scale-105 transition-transform"
                        style={{ borderColor: poly.color }}
                      >
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-white leading-tight whitespace-nowrap">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: poly.color }}
                          />
                          <span>{sp.code}</span>
                          <span
                            className={`font-mono px-1 rounded ${
                              isLow
                                ? 'bg-red-500/30 text-red-200'
                                : 'bg-white/15 text-amber-300'
                            }`}
                          >
                            {formatNumber(sp.current_tons, 0)} t
                          </span>
                        </div>
                        <div className="text-[9px] text-slate-200 truncate max-w-[140px] leading-tight mt-0.5">
                          {sp.material_name}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  // Single-zone Interactive Map Canvas
  const singleZoneCanvas = !photoUrl ? (
    <div className="aspect-video w-full rounded-lg border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center p-8 text-center">
      <div className="p-3 rounded-full bg-amber-50 border border-amber-200 mb-3">
        <ImagePlus className="h-7 w-7 text-amber-600" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">
        Sin fotografía para la zona de acopio «{selectedZone}»
      </h3>
      {canEditZones ? (
        <>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            Suba una fotografía aérea o plano de esta zona de acopio para trazar con poligonales cada acopio asignado, su color y sus existencias en tiempo real.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 cursor-pointer shadow-xs">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Subir Foto de Zona de Acopio</span>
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
              <span>Usar Vista Aérea de Acopios</span>
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs text-slate-500 mt-1 max-w-md flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          <span>
            La fotografía y las poligonales de acopios se configuran desde Administración → Inventario y Acopios.
          </span>
        </p>
      )}
    </div>
  ) : (
    <div className={`space-y-3 ${isFullscreen ? 'flex flex-col h-full' : ''}`}>
      <div
        className={`relative w-full overflow-hidden rounded-lg border border-slate-700/60 bg-slate-950 shadow-sm select-none touch-none ${
          isFullscreen ? 'flex-1 min-h-0 flex items-center justify-center' : ''
        }`}
      >
        {/* Floating Zoom & Fullscreen Controls */}
        <div className="absolute top-3 right-3 z-40 flex items-center gap-1.5 bg-slate-950/85 backdrop-blur-xs border border-slate-700 rounded-md p-1 shadow-lg">
          {focusedStockpile && focusedPolygon && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold text-amber-300 border-r border-slate-700 mr-0.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: focusedPolygon.color }}
              />
              <span className="max-w-[160px] truncate">
                {focusedStockpile.code} · {focusedStockpile.material_name}
              </span>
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
              title="Ver zona completa"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-amber-400 text-slate-950 rounded hover:bg-amber-300 transition-colors"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Zona completa</span>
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

        {/* Hint pill */}
        {mode === 'view' && !editingPolyId && zoom.scale <= 1.01 && polygons.length > 0 && (
          <div className="absolute bottom-3 left-3 z-30 pointer-events-none px-2.5 py-1 rounded bg-slate-950/75 text-[11px] text-slate-200 border border-slate-700/80">
            Doble clic en cualquier acopio para ampliar · Use «Todas las zonas» para ver todo a la vez
          </div>
        )}

        {/* Inner Transformed Stage */}
        <div
          ref={stageRef}
          onClick={handleCanvasClick}
          onDoubleClick={handleCanvasDoubleClick}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => setHoverPoint(null)}
          style={{
            transform: `translate(${zoom.tx}%, ${zoom.ty}%) scale(${zoom.scale})`,
            transformOrigin: '0 0',
          }}
          className={`relative w-full transition-transform duration-300 ease-out ${
            mode === 'draw_polygon'
              ? 'cursor-crosshair'
              : draggingVertex
                ? 'cursor-grabbing'
                : 'cursor-default'
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoUrl}
            alt={`Zona de acopio ${selectedZone}`}
            draggable={false}
            className={`block w-full h-auto object-contain pointer-events-none ${
              isFullscreen ? 'max-h-[calc(100vh-170px)]' : 'max-h-[620px]'
            }`}
          />

          {/* SVG Polygons */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {polygons
              .filter((p) => p.id !== redrawingPolyId)
              .map((poly) => {
                const isHighlighted =
                  editingPolyId === poly.id ||
                  selectedPolyId === poly.id ||
                  zoom.focusedPolygonId === poly.id;
                return (
                  <polygon
                    key={poly.id}
                    points={poly.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                    fill={poly.color}
                    fillOpacity={isHighlighted ? 0.38 : 0.25}
                    stroke={poly.color}
                    strokeWidth={isHighlighted ? 0.72 : 0.48}
                    strokeDasharray={editingPolyId === poly.id ? '1.2 0.8' : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}

            {canEditZones && mode === 'draw_polygon' && draftPoints.length > 0 && (
              <g>
                {draftPoints.length >= 3 && (
                  <polygon
                    points={[...draftPoints, ...(hoverPoint ? [hoverPoint] : [])]
                      .map((p) => `${p.x},${p.y}`)
                      .join(' ')}
                    fill={draftColor}
                    fillOpacity={0.24}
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

          {/* Rich Stockpile Labels: Name/Code + Material + Live Stock (tons & m³) */}
          {polygons
            .filter((p) => p.id !== redrawingPolyId)
            .map((poly) => {
              const sp = stockpileById.get(poly.stockpile_id);
              if (!sp) return null;
              const center = getPolygonCentroid(poly.points);
              const isEditing = editingPolyId === poly.id;
              const isSelected = selectedPolyId === poly.id || zoom.focusedPolygonId === poly.id;
              const isLow = sp.current_tons <= sp.min_alert_tons;
              return (
                <button
                  key={`sp-label-${poly.id}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (mode !== 'view') return;
                    setSelectedPolyId(poly.id);
                    if (canEditZones) {
                      setEditingPolyId(isEditing ? null : poly.id);
                      setSelectedVertexIndex(null);
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (mode !== 'view' || editingPolyId) return;
                    handleFocusPolygon(poly);
                  }}
                  title={
                    canEditZones
                      ? 'Clic para editar poligonal · Doble clic para ampliar acopio'
                      : 'Clic para detalles · Doble clic para ampliar este acopio'
                  }
                  style={{ left: `${center.x}%`, top: `${center.y}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 z-10 ${
                    mode === 'view' ? 'cursor-pointer hover:z-20' : 'pointer-events-none'
                  }`}
                >
                  <div
                    style={{
                      borderColor: poly.color,
                      transform: `scale(${uiCounterScale})`,
                    }}
                    className={`px-2.5 py-1.5 rounded-md border-2 shadow-lg backdrop-blur-xs text-left transition-colors ${
                      isEditing || isSelected
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-950/90 text-white hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold leading-tight whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0 border border-white/40"
                          style={{ backgroundColor: poly.color }}
                        />
                        <span>{sp.code}</span>
                      </span>
                      <span
                        className={`font-mono text-[10px] px-1.5 py-0.5 rounded font-bold ${
                          isEditing || isSelected
                            ? 'bg-slate-950/15 text-slate-950'
                            : isLow
                              ? 'bg-red-500/30 text-red-200'
                              : 'bg-white/15 text-amber-300'
                        }`}
                      >
                        {formatNumber(sp.current_tons, 0)} t
                      </span>
                    </div>
                    <div
                      className={`text-[10px] font-medium truncate max-w-[175px] mt-0.5 ${
                        isEditing || isSelected ? 'text-slate-900' : 'text-slate-200'
                      }`}
                    >
                      {sp.material_name}
                    </div>
                    <div
                      className={`text-[9px] font-mono mt-0.5 ${
                        isEditing || isSelected ? 'text-slate-800' : 'text-slate-400'
                      }`}
                    >
                      {sp.granulometry} · {formatNumber(sp.current_m3 ?? 0, 0)} m³
                    </div>
                  </div>
                </button>
              );
            })}

          {/* Admin-only Draft Vertices */}
          {canEditZones &&
            mode === 'draw_polygon' &&
            draftPoints.map((pt, idx) => {
              const isClosableFirst = idx === 0 && draftPoints.length >= 3;
              return (
                <button
                  key={`sp-draft-${idx}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isClosableFirst) finishDrawingPolygon();
                  }}
                  style={{
                    left: `${pt.x}%`,
                    top: `${pt.y}%`,
                    borderColor: isClosableFirst ? '#10b981' : draftColor,
                    transform: `translate(-50%, -50%) scale(${uiCounterScale})`,
                  }}
                  title={
                    isClosableFirst
                      ? 'Clic aquí para cerrar la poligonal del acopio'
                      : `Vértice ${idx + 1}`
                  }
                  className={`absolute z-20 rounded-full border-2 shadow flex items-center justify-center font-mono text-[9px] font-bold ${
                    isClosableFirst
                      ? 'h-6 w-6 bg-emerald-500 text-white ring-4 ring-emerald-400/50 cursor-pointer'
                      : 'h-5 w-5 bg-white text-slate-900 pointer-events-none'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}

          {/* Admin-only Editable Midpoints & Numbered Vertices */}
          {canEditZones && editingPolygon && (
            <>
              {editingPolygon.points.map((pt, idx) => {
                const nextPt =
                  editingPolygon.points[(idx + 1) % editingPolygon.points.length];
                const mid: MapPoint = {
                  x: Math.round(((pt.x + nextPt.x) / 2) * 100) / 100,
                  y: Math.round(((pt.y + nextPt.y) / 2) * 100) / 100,
                };
                return (
                  <div
                    key={`sp-mid-${editingPolygon.id}-${idx}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      handleInsertVertexOnEdge(
                        editingPolygon.id,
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
                    title="Pulse o arrastre para insertar un nuevo vértice"
                    className="absolute z-20 h-4 w-4 rounded-full bg-slate-900/90 text-amber-300 border border-white shadow flex items-center justify-center text-[11px] font-bold leading-none cursor-copy hover:bg-amber-400 hover:text-slate-950"
                  >
                    +
                  </div>
                );
              })}

              {editingPolygon.points.map((pt, idx) => {
                const isSelectedVertex = selectedVertexIndex === idx;
                return (
                  <div
                    key={`sp-edit-v-${editingPolygon.id}-${idx}`}
                    onPointerDown={(e) => {
                      if (e.button === 2) return;
                      e.stopPropagation();
                      hasDraggedRef.current = false;
                      setSelectedVertexIndex(idx);
                      setDraggingVertex({ polyId: editingPolygon.id, pointIndex: idx });
                      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedVertexIndex(idx);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleDeleteVertex(editingPolygon.id, idx);
                    }}
                    style={{
                      left: `${pt.x}%`,
                      top: `${pt.y}%`,
                      borderColor: editingPolygon.color,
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
        </div>
      </div>

      {/* Selected Stockpile Inspector Card */}
      {selectedPolygon && selectedStockpile && (
        <div className="bg-white border border-slate-200 rounded-lg p-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span
              className="h-9 w-9 rounded-md shrink-0 border-2 border-white shadow-sm flex items-center justify-center text-white font-mono text-[10px] font-bold"
              style={{ backgroundColor: selectedPolygon.color }}
            >
              {selectedStockpile.code.slice(-4)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-semibold text-slate-900">
                  {selectedStockpile.code} · {selectedStockpile.material_name}
                </h4>
                <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                  {selectedStockpile.granulometry}
                </span>
                {selectedStockpile.current_tons <= selectedStockpile.min_alert_tons && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Bajo mínimo
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mt-1 font-mono">
                <span>
                  Existencias:{' '}
                  <strong className="text-slate-900">
                    {formatNumber(selectedStockpile.current_tons, 0)} t
                  </strong>{' '}
                  ({formatNumber(selectedStockpile.current_m3 ?? 0, 0)} m³)
                </span>
                <span>
                  Capacidad: {formatNumber(selectedStockpile.max_capacity_tons, 0)} t (
                  {Math.min(
                    100,
                    Math.round(
                      (selectedStockpile.current_tons /
                        Math.max(1, selectedStockpile.max_capacity_tons)) *
                        100,
                    ),
                  )}
                  %)
                </span>
                {selectedPolygon.notes && (
                  <span className="font-sans text-slate-500">{selectedPolygon.notes}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleFocusPolygon(selectedPolygon)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300"
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {zoom.focusedPolygonId === selectedPolygon.id && zoom.scale > 1.05
                  ? 'Restablecer'
                  : 'Ampliar acopio'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedPolyId(null)}
              className="p-1.5 text-slate-400 hover:text-slate-700"
              aria-label="Cerrar detalle"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // Right Sidebar for Single Zone View
  const singleZoneSidebar = (
    <div
      className={`divide-y divide-slate-200 flex flex-col bg-white ${
        isFullscreen ? 'h-full overflow-y-auto' : ''
      }`}
    >
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 flex items-center gap-1.5">
            <Layers className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span>Acopios en esta Zona ({polygons.length})</span>
          </h3>
          <div className="flex items-center gap-1.5 shrink-0">
            {canEditZones ? (
              <button
                type="button"
                disabled={!photoUrl || data.stockpiles.length === 0}
                onClick={startNewPolygonDraw}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-50 transition-colors shrink-0"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>Trazar Acopio</span>
              </button>
            ) : (
              <span className="text-[10px] font-medium text-slate-400">Edición en Admin</span>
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

        {polygons.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            {canEditZones
              ? 'Aún no hay acopios trazados en esta zona. Pulse «Trazar Acopio» y dibuje su poligonal sobre la fotografía.'
              : 'No hay acopios trazados en esta zona todavía. El administrador puede dibujarlos desde Administración → Inventario y Acopios.'}
          </p>
        ) : (
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {polygons.map((poly) => {
              const sp = stockpileById.get(poly.stockpile_id);
              const isEditing = canEditZones && editingPolyId === poly.id;
              const isFocused = zoom.focusedPolygonId === poly.id && zoom.scale > 1.05;
              const isLow = sp ? sp.current_tons <= sp.min_alert_tons : false;

              return (
                <div
                  key={poly.id}
                  className={`p-2.5 rounded-md border text-xs transition-colors ${
                    isEditing
                      ? 'border-sky-400 bg-sky-50/70'
                      : isFocused
                        ? 'border-amber-400 bg-amber-50/70'
                        : 'border-slate-200 bg-slate-50/60 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleFocusPolygon(poly)}
                      className="flex items-start gap-2 min-w-0 text-left flex-1"
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-sm shrink-0 border border-black/10 mt-0.5"
                        style={{ backgroundColor: poly.color }}
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {sp ? `${sp.code} · ${sp.material_name}` : `Acopio #${poly.stockpile_id}`}
                        </div>
                        {sp && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono mt-0.5">
                            <span
                              className={
                                isLow ? 'text-red-700 font-bold' : 'text-slate-700 font-semibold'
                              }
                            >
                              {formatNumber(sp.current_tons, 0)} t
                            </span>
                            <span className="text-slate-500">
                              {formatNumber(sp.current_m3 ?? 0, 0)} m³
                            </span>
                            <span className="text-slate-400">{sp.granulometry}</span>
                          </div>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleFocusPolygon(poly)}
                        title={isFocused ? 'Restablecer zoom' : 'Ampliar este acopio'}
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
                              setRedrawingPolyId(null);
                              setEditingPolyId(isEditing ? null : poly.id);
                              setSelectedVertexIndex(null);
                            }}
                            title="Editar acopio, color y poligonal"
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
                            onClick={() => handleDeletePolygon(poly.id)}
                            title="Eliminar acopio del plano"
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
                          Acopio asignado
                        </label>
                        <select
                          value={poly.stockpile_id}
                          onChange={(e) =>
                            handleUpdatePolygonMeta(poly.id, {
                              stockpile_id: Number(e.target.value),
                            })
                          }
                          className="w-full px-2 py-1 text-xs bg-white border border-sky-300 rounded"
                        >
                          {data.stockpiles.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.code} · {s.material_name} ({formatNumber(s.current_tons, 0)} t)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                          Notas de ubicación
                        </label>
                        <input
                          value={poly.notes ?? ''}
                          onChange={(e) =>
                            updatePolygonsState(
                              polygons.map((item) =>
                                item.id === poly.id
                                  ? { ...item, notes: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Bahía, acceso de palas, observaciones..."
                          className="w-full px-2 py-1 text-xs bg-white border border-sky-300 rounded"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1">
                          {STOCKPILE_COLORS.map((c) => (
                            <button
                              key={c.hex}
                              type="button"
                              title={c.label}
                              onClick={() => handleUpdatePolygonMeta(poly.id, { color: c.hex })}
                              className={`h-4 w-4 rounded-full border ${
                                poly.color === c.hex
                                  ? 'border-slate-900 scale-110'
                                  : 'border-white'
                              }`}
                              style={{ backgroundColor: c.hex }}
                            />
                          ))}
                        </div>
                        <span className="text-[10px] font-mono text-sky-900 shrink-0">
                          {poly.points.length} pts
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => startRedrawPolygon(poly)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300"
                        >
                          <PenTool className="h-3 w-3" aria-hidden="true" />
                          <span>Redibujar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdatePolygonMeta(poly.id, { notes: poly.notes ?? '' });
                            setEditingPolyId(null);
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

      {/* Quick Switch to Other Stockpile Zones */}
      {stockpileZones.length > 1 && (
        <div className="p-4 space-y-2">
          <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
            Otras Zonas de Acopio
          </h4>
          <div className="space-y-1.5">
            {stockpileZones.map((zn) => {
              const cfg = allZonesConfigs.find((c) => c.stockpile_zone === zn);
              const isCurrent = zn === selectedZone;
              return (
                <button
                  key={zn}
                  type="button"
                  onClick={() => handleSelectZone(zn)}
                  className={`w-full px-2.5 py-2 rounded-md border text-xs flex items-center justify-between gap-2 text-left transition-colors ${
                    isCurrent
                      ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{zn}</span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                      isCurrent
                        ? 'bg-amber-400 text-slate-950 font-bold'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {cfg?.polygons.length ?? 0} acopios
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const headerActionButtons = (
    <>
      {/* Single Zone vs All Zones Scope Switcher */}
      <div className="inline-flex items-center bg-slate-800 p-0.5 rounded-md border border-slate-700">
        <button
          type="button"
          onClick={() => setViewScope('single')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded transition-colors ${
            viewScope === 'single'
              ? 'bg-amber-400 text-slate-950 font-bold'
              : 'text-slate-200 hover:bg-slate-700'
          }`}
        >
          <Square className="h-3 w-3" aria-hidden="true" />
          <span>Una zona</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setViewScope('all');
            setMode('view');
            setEditingPolyId(null);
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded transition-colors ${
            viewScope === 'all'
              ? 'bg-amber-400 text-slate-950 font-bold'
              : 'text-slate-200 hover:bg-slate-700'
          }`}
        >
          <Grid2x2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Todas las zonas ({stockpileZones.length})</span>
        </button>
      </div>

      {viewScope === 'single' && (
        <select
          value={selectedZone}
          onChange={(e) => handleSelectZone(e.target.value)}
          aria-label="Zona de acopio"
          className="px-3 py-2 text-xs font-medium bg-slate-800 border border-slate-700 text-white rounded-md"
        >
          {stockpileZones.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
      )}

      {canEditZones && viewScope === 'single' && (
        <>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300 cursor-pointer shadow-xs transition-colors whitespace-nowrap">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{photoUrl ? 'Cambiar Foto' : 'Subir Foto Zona'}</span>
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

      {viewScope === 'single' && (
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          title={
            sidebarOpen
              ? 'Ocultar listado lateral hacia la derecha'
              : 'Desplegar listado lateral'
          }
          aria-label={
            sidebarOpen
              ? 'Ocultar listado lateral hacia la derecha'
              : 'Desplegar listado lateral'
          }
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 text-slate-200 border border-slate-700 rounded-md hover:bg-slate-700 transition-colors whitespace-nowrap"
        >
          {sidebarOpen ? (
            <>
              <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ocultar listado</span>
            </>
          ) : (
            <>
              <PanelRightOpen className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Mostrar listado</span>
            </>
          )}
        </button>
      )}

      <button
        type="button"
        onClick={() => setIsFullscreen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-emerald-500 text-slate-950 rounded-md hover:bg-emerald-400 transition-colors whitespace-nowrap"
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
    </>
  );

  const headerControls = (
    <div className="bg-slate-900 border-l-4 border-amber-500 border-b border-slate-800 px-5 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-white">
      <div>
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <Layers className="h-5 w-5 text-amber-400" aria-hidden="true" />
          <span>
            {canEditZones
              ? 'Editor de Zonas de Acopio y Poligonales de Áridos'
              : 'Plano Visual de Zonas de Acopio y Existencias'}
          </span>
        </h2>
        <p className="text-xs text-slate-300 mt-0.5">
          {canEditZones
            ? 'Suba fotografías por zona de acopio y dibuje poligonales multipunto asignando cada acopio con su color, material y existencias'
            : 'Visualice una sola zona o todas las zonas de acopio a la vez, amplíe cada acopio con doble clic y abra a pantalla completa'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">{headerActionButtons}</div>
    </div>
  );

  const toolbarBars = (
    <>
      {canEditZones && viewScope === 'single' && (
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMode('view');
                setDraftPoints([]);
                setHoverPoint(null);
                setRedrawingPolyId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'view'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <MousePointer2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ver / Ampliar Acopios</span>
            </button>

            <button
              type="button"
              disabled={!photoUrl || data.stockpiles.length === 0}
              onClick={startNewPolygonDraw}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors disabled:opacity-50 ${
                mode === 'draw_polygon'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dibujar Poligonal de Acopio</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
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
      )}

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

      {/* Admin-only Draw Stockpile Polygon Bar */}
      {canEditZones && viewScope === 'single' && mode === 'draw_polygon' && (
        <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-amber-950">
                {redrawingPolyId
                  ? 'Redibujando poligonal de acopio:'
                  : 'Nueva poligonal de acopio:'}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 font-mono text-[11px] font-bold">
                {draftPoints.length} {draftPoints.length === 1 ? 'punto' : 'puntos'}
              </span>
              <span className="text-[11px] text-amber-900">
                Marque los vértices sobre el montón de árido; cierre pulsando el punto <strong>1</strong>, doble clic o el botón verde.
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
              <button
                type="button"
                disabled={draftPoints.length < 3}
                onClick={finishDrawingPolygon}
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
                  setRedrawingPolyId(null);
                  setMode('view');
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancelar
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-amber-200/80">
            <select
              value={draftStockpileId}
              onChange={(e) => setDraftStockpileId(Number(e.target.value))}
              aria-label="Acopio asignado"
              className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-md text-slate-900 font-medium"
            >
              {data.stockpiles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.material_name} ({formatNumber(s.current_tons, 0)} t)
                </option>
              ))}
            </select>
            <input
              value={draftNotes}
              onChange={(e) => setDraftNotes(e.target.value)}
              placeholder="Notas de ubicación / bahía (opcional)..."
              className="px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-md flex-1 min-w-[180px]"
            />
            <div className="flex items-center gap-1">
              {STOCKPILE_COLORS.map((c) => (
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

      {/* Admin-only Active Editing Polygon Bar */}
      {canEditZones && viewScope === 'single' && mode === 'view' && editingPolygon && (
        <div className="px-5 py-3 bg-sky-50 border-b border-sky-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="h-3 w-3 rounded-sm shrink-0 border border-black/10"
              style={{ backgroundColor: editingPolygon.color }}
            />
            <span className="text-xs font-bold text-sky-950">
              Editando acopio:{' '}
              {stockpileById.get(editingPolygon.stockpile_id)?.code ?? `#${editingPolygon.stockpile_id}`}
            </span>
            <span className="px-2 py-0.5 rounded bg-sky-200/80 text-sky-950 font-mono text-[11px] font-bold">
              {editingPolygon.points.length} vértices
            </span>
            <span className="text-[11px] text-sky-900">
              Arrastre vértices · Pulse o arrastre los <strong>+</strong> para añadir puntos · Clic derecho en un vértice para borrarlo.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {selectedVertexIndex !== null && editingPolygon.points.length > 3 && (
              <button
                type="button"
                onClick={() => handleDeleteVertex(editingPolygon.id, selectedVertexIndex)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-md hover:bg-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Eliminar vértice #{selectedVertexIndex + 1}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => startRedrawPolygon(editingPolygon)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-amber-400 text-slate-950 rounded-md hover:bg-amber-300"
            >
              <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Redibujar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingPolyId(null);
                setSelectedVertexIndex(null);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Terminar</span>
            </button>
          </div>
        </div>
      )}
    </>
  );

  // Fullscreen Mode — supports BOTH Single Zone AND All Zones Simultaneously!
  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col">
        {headerControls}
        {canEditZones && viewScope === 'single' && showPhotoUrlInput && (
          <form
            onSubmit={handleApplyPhotoUrl}
            className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <input
              value={photoUrlDraft}
              onChange={(e) => setPhotoUrlDraft(e.target.value)}
              placeholder="Pegue URL de imagen (https://... o /images/quarry_stockpile_yard.jpg)"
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
        {toolbarBars}
        {viewScope === 'all' ? (
          allZonesGridContent
        ) : (
          <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            <div className="flex-1 min-w-0 p-3 bg-slate-900 flex flex-col min-h-0 overflow-hidden transition-all duration-300">
              {singleZoneCanvas}
            </div>
            <div
              aria-hidden={!sidebarOpen}
              className={`min-h-0 overflow-y-auto bg-white transition-all duration-300 ease-out shrink-0 ${
                sidebarOpen
                  ? 'w-full lg:w-[340px] xl:w-[380px] border-t lg:border-t-0 lg:border-l border-slate-800 translate-x-0 opacity-100'
                  : 'h-0 lg:h-auto w-full lg:w-0 overflow-hidden border-0 translate-x-full opacity-0 pointer-events-none'
              }`}
            >
              {singleZoneSidebar}
            </div>
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Desplegar panel de acopios"
                aria-label="Desplegar panel de acopios"
                className="absolute top-4 right-0 z-30 inline-flex items-center gap-1.5 pl-3 pr-2.5 py-2 rounded-l-md bg-slate-900/95 hover:bg-slate-800 text-white border border-r-0 border-amber-400/70 shadow-lg text-xs font-semibold transition-all"
              >
                <PanelRightOpen className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <span>Acopios ({polygons.length})</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <CollapsibleSection
        title={
          canEditZones
            ? 'Editor de Zonas de Acopio y Poligonales de Áridos'
            : 'Plano Visual de Zonas de Acopio y Existencias'
        }
        subtitle={
          canEditZones
            ? 'Suba fotografías por zona de acopio y dibuje poligonales multipunto asignando cada acopio con su color, material y existencias'
            : 'Visualice una sola zona o todas las zonas de acopio a la vez, amplíe cada acopio con doble clic y abra a pantalla completa'
        }
        icon={<Layers className="h-5 w-5 text-amber-400" aria-hidden="true" />}
        headerActions={headerActionButtons}
        defaultOpen={false}
      >

        {canEditZones && viewScope === 'single' && showPhotoUrlInput && (
          <form
            onSubmit={handleApplyPhotoUrl}
            className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <input
              value={photoUrlDraft}
              onChange={(e) => setPhotoUrlDraft(e.target.value)}
              placeholder="Pegue URL de imagen (https://... o /images/quarry_stockpile_yard.jpg)"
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

        {toolbarBars}

        {viewScope === 'all' ? (
          allZonesGridContent
        ) : (
          <div className="relative flex flex-col xl:flex-row overflow-hidden">
            <div
              className={`flex-1 min-w-0 p-4 sm:p-5 bg-slate-100/80 transition-all duration-300 ${
                sidebarOpen ? 'border-b xl:border-b-0 xl:border-r border-slate-200' : ''
              }`}
            >
              {singleZoneCanvas}
            </div>
            <div
              aria-hidden={!sidebarOpen}
              className={`bg-white transition-all duration-300 ease-out shrink-0 ${
                sidebarOpen
                  ? 'w-full xl:w-[360px] 2xl:w-[400px] translate-x-0 opacity-100'
                  : 'h-0 xl:h-auto w-full xl:w-0 overflow-hidden translate-x-full opacity-0 pointer-events-none'
              }`}
            >
              {singleZoneSidebar}
            </div>
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Desplegar panel de acopios"
                aria-label="Desplegar panel de acopios"
                className="absolute top-5 right-0 z-30 inline-flex items-center gap-1.5 pl-3 pr-2.5 py-2 rounded-l-md bg-slate-900/95 hover:bg-slate-800 text-white border border-r-0 border-amber-400/70 shadow-lg text-xs font-semibold transition-all"
              >
                <PanelRightOpen className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <span>Acopios ({polygons.length})</span>
              </button>
            )}
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
}
