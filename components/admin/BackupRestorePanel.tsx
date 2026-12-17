'use client';

import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileArchive,
  Image as ImageIcon,
  RefreshCw,
  Settings2,
  Upload,
} from 'lucide-react';
import { erpFetch } from '@/lib/client-auth';
import { CollapsibleSection } from '@/components/CollapsibleSection';

interface BackupInspectSummary {
  format: string;
  appName: string;
  appVersion: string;
  exportedAt: string;
  exportedBy: string;
  storageEngine: string;
  hasData: boolean;
  hasPhotos: boolean;
  hasConfig: boolean;
  counts: {
    stockpiles: number;
    stockMovements: number;
    productionLogs: number;
    fleetUnits: number;
    maintenanceTasks: number;
    complianceDeadlines: number;
    fuelMileageLogs: number;
    workers: number;
    attendanceLogs: number;
    appUsers: number;
    photosCount: number;
  };
}

export function BackupRestorePanel({
  onRefresh,
}: {
  onRefresh: () => Promise<void>;
}) {
  // Backup export options
  const [backupIncludeData, setBackupIncludeData] = useState(true);
  const [backupIncludePhotos, setBackupIncludePhotos] = useState(true);
  const [backupIncludeConfig, setBackupIncludeConfig] = useState(true);
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  // Restore upload & inspection state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inspectingZip, setInspectingZip] = useState(false);
  const [inspectSummary, setInspectSummary] = useState<BackupInspectSummary | null>(null);
  const [restoreData, setRestoreData] = useState(true);
  const [restorePhotos, setRestorePhotos] = useState(true);
  const [restoreConfig, setRestoreConfig] = useState(true);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [restoringZip, setRestoringZip] = useState(false);

  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  async function handleDownloadBackup() {
    if (!backupIncludeData && !backupIncludePhotos && !backupIncludeConfig) {
      setFeedback({
        ok: false,
        message: 'Seleccione al menos un bloque (Datos, Fotos o Configuración) para generar el backup.',
      });
      return;
    }

    setDownloadingBackup(true);
    setFeedback(null);
    try {
      const qs = new URLSearchParams({
        data: backupIncludeData ? '1' : '0',
        photos: backupIncludePhotos ? '1' : '0',
        config: backupIncludeConfig ? '1' : '0',
      });
      const res = await erpFetch(`/api/admin/backup?${qs.toString()}`, {
        method: 'GET',
        cache: 'no-store',
      });

      if (!res.ok) {
        let errText = 'No se pudo generar el backup ZIP.';
        try {
          const json = (await res.json()) as { error?: string };
          if (json.error) errText = json.error;
        } catch {
          // ignore
        }
        throw new Error(errText);
      }

      const blob = await res.blob();
      const disp = res.headers.get('content-disposition') || '';
      const match = disp.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || `minetrace-backup-${new Date().toISOString().slice(0, 10)}.zip`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setFeedback({
        ok: true,
        message: `Copia de seguridad descargada correctamente (${filename}).`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Error al descargar el backup ZIP.',
      });
    } finally {
      setDownloadingBackup(false);
    }
  }

  async function handleSelectRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    setInspectSummary(null);
    setConfirmOverwrite(false);
    setFeedback(null);

    if (!file) return;

    setInspectingZip(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('mode', 'inspect');

      const res = await erpFetch('/api/admin/restore', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'No se pudo analizar el archivo ZIP.');
      }
      const summary = json.inspect as BackupInspectSummary;
      setInspectSummary(summary);
      setRestoreData(summary.hasData);
      setRestorePhotos(summary.hasPhotos);
      setRestoreConfig(summary.hasConfig);
    } catch (err) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'El archivo seleccionado no es un backup ZIP válido.',
      });
    } finally {
      setInspectingZip(false);
    }
  }

  async function handleExecuteRestore() {
    if (!selectedFile || !inspectSummary) {
      setFeedback({
        ok: false,
        message: 'Seleccione primero un archivo .zip válido para restaurar.',
      });
      return;
    }
    if (!restoreData && !restorePhotos && !restoreConfig) {
      setFeedback({
        ok: false,
        message: 'Seleccione al menos un apartado a restaurar (Datos, Fotos o Configuración).',
      });
      return;
    }
    if (!confirmOverwrite) {
      setFeedback({
        ok: false,
        message: 'Marque la casilla de confirmación antes de ejecutar la restauración.',
      });
      return;
    }

    setRestoringZip(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('mode', 'restore');
      fd.append('restoreData', restoreData ? '1' : '0');
      fd.append('restorePhotos', restorePhotos ? '1' : '0');
      fd.append('restoreConfig', restoreConfig ? '1' : '0');

      const res = await erpFetch('/api/admin/restore', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Error al restaurar desde el archivo ZIP.');
      }

      const counts = json.result?.counts;
      const details = counts
        ? ` Trabajadores: ${counts.workers}, Acopios: ${counts.stockpiles}, Flota: ${counts.fleetUnits}, Fichajes: ${counts.attendanceLogs}, Fotos aplicadas: ${counts.photosApplied}.`
        : '';

      setFeedback({
        ok: true,
        message: `${json.message || 'Restauración completada.'}${details}`,
      });
      setSelectedFile(null);
      setInspectSummary(null);
      setConfirmOverwrite(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await onRefresh();
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'No se pudo completar la restauración.',
      });
    } finally {
      setRestoringZip(false);
    }
  }

  return (
    <CollapsibleSection
      title="Backup y Restauración Completa (.ZIP)"
      subtitle="Exporte una copia íntegra de datos, fotos de empleados/flota/planos, usuarios y configuración en un archivo ZIP, o restaure el sistema desde un backup previo"
      icon={<Archive className="h-4 w-4 text-amber-400" aria-hidden="true" />}
      defaultOpen={true}
      contentClassName="p-5 space-y-5"
    >
      {feedback && (
        <div
          className={`p-3 rounded-md border text-xs font-medium flex items-start gap-2 ${
            feedback.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. EXPORTAR / GENERAR BACKUP ZIP */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="h-9 w-9 rounded-md bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
                <FileArchive className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Generar Backup de la Aplicación (.ZIP)
                </h4>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Empaqueta en un único archivo ZIP las tablas operativas, credenciales cifradas, fotografías y la configuración del ERP junto al esquema SQL.
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-start gap-2.5 p-2.5 rounded-md bg-white border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={backupIncludeData}
                  onChange={(e) => setBackupIncludeData(e.target.checked)}
                  className="mt-0.5 accent-amber-600"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <Database className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                    <span>Datos operativos y usuarios (JSON + SQL)</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Acopios, movimientos, partes, flota, mantenimiento, plazos, repostajes, personal, fichajes y accesos.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-2.5 rounded-md bg-white border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={backupIncludePhotos}
                  onChange={(e) => setBackupIncludePhotos(e.target.checked)}
                  className="mt-0.5 accent-amber-600"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                    <span>Fotos e imágenes (carpeta photos/)</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Logotipo de empresa, fotos carnet de trabajadores, fotos de flota y planos de centros y acopios.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-2.5 rounded-md bg-white border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={backupIncludeConfig}
                  onChange={(e) => setBackupIncludeConfig(e.target.checked)}
                  className="mt-0.5 accent-amber-600"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <Settings2 className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                    <span>Configuración global y permisos</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Datos de empresa, centros, zonas, puestos, turnos, parámetros SQL/SMTP y matriz de permisos.
                  </div>
                </div>
              </label>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadBackup}
            disabled={downloadingBackup}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors disabled:opacity-60"
          >
            {downloadingBackup ? (
              <RefreshCw className="h-4 w-4 animate-spin text-amber-400" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4 text-amber-400" aria-hidden="true" />
            )}
            <span>
              {downloadingBackup
                ? 'Empaquetando Backup ZIP...'
                : 'Descargar Copia de Seguridad (.zip)'}
            </span>
          </button>
        </div>

        {/* 2. RESTAURAR DESDE ARCHIVO ZIP */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="h-9 w-9 rounded-md bg-amber-600 text-white flex items-center justify-center shrink-0">
                <Upload className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Restaurar Datos desde Backup (.ZIP)
                </h4>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Suba un archivo ZIP generado previamente para inspeccionar su contenido y restaurar datos, fotografías o configuración de forma segura.
                </p>
              </div>
            </div>

            <div className="p-3 rounded-md bg-white border border-dashed border-slate-300 space-y-2">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-md hover:bg-amber-400 cursor-pointer transition-colors">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{selectedFile ? 'Cambiar archivo .zip' : 'Seleccionar archivo .zip'}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".zip,application/zip,application/x-zip-compressed"
                  onChange={handleSelectRestoreFile}
                  className="hidden"
                />
              </label>

              {selectedFile ? (
                <div className="text-xs text-slate-700 font-mono truncate">
                  {selectedFile.name} ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                </div>
              ) : (
                <div className="text-[11px] text-slate-500">
                  Formatos aceptados: archivos .zip exportados por MINETRACE (máx. 60 MB).
                </div>
              )}

              {inspectingZip && (
                <div className="text-xs text-amber-700 flex items-center gap-1.5 pt-1">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Analizando contenido del archivo ZIP...</span>
                </div>
              )}
            </div>

            {inspectSummary && (
              <div className="p-3 rounded-md bg-white border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="text-xs font-bold text-slate-900">
                    Contenido detectado ({inspectSummary.appName} · {inspectSummary.appVersion})
                  </div>
                  {inspectSummary.exportedAt && (
                    <span className="text-[11px] font-mono text-slate-500">
                      {new Date(inspectSummary.exportedAt).toLocaleString('es-ES')}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="p-1.5 rounded bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 block">Trabajadores</span>
                    <strong className="font-mono text-slate-900">{inspectSummary.counts.workers}</strong>
                  </div>
                  <div className="p-1.5 rounded bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 block">Fichajes</span>
                    <strong className="font-mono text-slate-900">{inspectSummary.counts.attendanceLogs}</strong>
                  </div>
                  <div className="p-1.5 rounded bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 block">Flota / Acopios</span>
                    <strong className="font-mono text-slate-900">
                      {inspectSummary.counts.fleetUnits} / {inspectSummary.counts.stockpiles}
                    </strong>
                  </div>
                  <div className="p-1.5 rounded bg-slate-50 border border-slate-100">
                    <span className="text-slate-500 block">Fotos</span>
                    <strong className="font-mono text-slate-900">{inspectSummary.counts.photosCount}</strong>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-1 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!inspectSummary.hasData}
                      checked={restoreData && inspectSummary.hasData}
                      onChange={(e) => setRestoreData(e.target.checked)}
                      className="accent-amber-600"
                    />
                    <span className={inspectSummary.hasData ? 'text-slate-800 font-medium' : 'text-slate-400'}>
                      Restaurar Datos
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!inspectSummary.hasPhotos}
                      checked={restorePhotos && inspectSummary.hasPhotos}
                      onChange={(e) => setRestorePhotos(e.target.checked)}
                      className="accent-amber-600"
                    />
                    <span className={inspectSummary.hasPhotos ? 'text-slate-800 font-medium' : 'text-slate-400'}>
                      Restaurar Fotos
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!inspectSummary.hasConfig}
                      checked={restoreConfig && inspectSummary.hasConfig}
                      onChange={(e) => setRestoreConfig(e.target.checked)}
                      className="accent-amber-600"
                    />
                    <span className={inspectSummary.hasConfig ? 'text-slate-800 font-medium' : 'text-slate-400'}>
                      Restaurar Configuración
                    </span>
                  </label>
                </div>

                <label className="flex items-start gap-2 pt-1 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded p-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmOverwrite}
                    onChange={(e) => setConfirmOverwrite(e.target.checked)}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    Confirmo que deseo reemplazar los apartados seleccionados con el contenido de este backup ZIP.
                  </span>
                </label>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExecuteRestore}
            disabled={!inspectSummary || !confirmOverwrite || restoringZip || inspectingZip}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors disabled:opacity-50"
          >
            {restoringZip ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {restoringZip ? 'Restaurando desde ZIP...' : 'Restaurar Backup desde ZIP'}
            </span>
          </button>
        </div>
      </div>
    </CollapsibleSection>
  );
}
