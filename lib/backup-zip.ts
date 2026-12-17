import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { DEFAULT_APP_NAME, DEFAULT_APP_VERSION } from './brand';
import type { ErpBackupBundle } from './db';
import { MARIADB_TABLES } from './mariadb-schema';
import type { ErpSettings } from './types';

export const MAX_BACKUP_ZIP_BYTES = 60 * 1024 * 1024; // 60 MB upload cap
const MAX_ZIP_ENTRIES = 2000;
const MAX_ZIP_UNCOMPRESSED_BYTES = 120 * 1024 * 1024; // 120 MB uncompressed cap

export interface BackupPhotoRef {
  zipPath: string;
  target:
    | 'company_logo'
    | 'worker'
    | 'fleet'
    | 'work_center_map'
    | 'stockpile_zone_map'
    | 'static_asset';
  mimeType: string;
  id?: number;
  code?: string;
  name?: string;
}

export interface BackupManifest {
  format: 'minetrace-erp-backup-v1';
  appName: string;
  appVersion: string;
  exportedAt: string;
  exportedBy: string;
  storageEngine: 'mariadb' | 'local-preview';
  includes: {
    data: boolean;
    photos: boolean;
    config: boolean;
    schema: boolean;
  };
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
  photoRefs: BackupPhotoRef[];
}

export interface BackupInspectSummary {
  format: string;
  appName: string;
  appVersion: string;
  exportedAt: string;
  exportedBy: string;
  storageEngine: string;
  hasData: boolean;
  hasPhotos: boolean;
  hasConfig: boolean;
  counts: BackupManifest['counts'];
}

function slugSafe(input: string, fallback = 'item'): string {
  const clean = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

function parseImageDataUri(
  uri: string | undefined,
): { mimeType: string; ext: string; buffer: Buffer } | null {
  if (!uri || typeof uri !== 'string') return null;
  const match = uri.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) return null;
  return { mimeType, ext, buffer };
}

function detectAllowedImageMime(filePath: string, buf: Buffer): string | null {
  const ext = path.extname(filePath).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) return null;

  // Verify magic bytes for PNG, JPEG, and WebP
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function assertSafeZipEntryPath(entryName: string): void {
  if (
    !entryName ||
    entryName.includes('\0') ||
    entryName.includes('\\') ||
    entryName.startsWith('/') ||
    /^[a-zA-Z]:/.test(entryName)
  ) {
    throw new Error(`Ruta no permitida dentro del archivo ZIP: ${entryName}`);
  }
  const segments = entryName.split('/');
  if (segments.some((s) => s === '..')) {
    throw new Error(`Ruta transversal no permitida en ZIP: ${entryName}`);
  }
}

async function collectPublicStaticImages(
  basePublicDir: string,
  relSubDir: string,
): Promise<Array<{ relPath: string; buffer: Buffer; mimeType: string }>> {
  const targetDir = path.resolve(basePublicDir, relSubDir);
  if (targetDir !== basePublicDir && !targetDir.startsWith(basePublicDir + path.sep)) {
    return [];
  }

  const results: Array<{ relPath: string; buffer: Buffer; mimeType: string }> = [];
  try {
    const entries = await fs.readdir(targetDir, { withFileTypes: true });
    for (const entry of entries) {
      const childRel = path.posix.join(relSubDir.replace(/\\/g, '/'), entry.name);
      if (entry.isDirectory()) {
        const nested = await collectPublicStaticImages(basePublicDir, childRel);
        results.push(...nested);
      } else if (entry.isFile()) {
        const resolvedFile = path.resolve(basePublicDir, childRel);
        if (!resolvedFile.startsWith(basePublicDir + path.sep)) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) continue;
        const buf = await fs.readFile(resolvedFile);
        const mimeType = detectAllowedImageMime(entry.name, buf);
        if (mimeType) {
          results.push({ relPath: childRel, buffer: buf, mimeType });
        }
      }
    }
  } catch {
    // directory may not exist
  }
  return results;
}

function stripDataUriIfExcluded(value: string | undefined, keepDataUri: boolean): string {
  if (!value) return '';
  if (keepDataUri) return value;
  return value.startsWith('data:') ? '' : value;
}

export async function createBackupZipBuffer(
  bundle: ErpBackupBundle,
  options: {
    includeData: boolean;
    includePhotos: boolean;
    includeConfig: boolean;
    exportedBy: string;
  },
): Promise<{ buffer: Buffer; manifest: BackupManifest }> {
  const zip = new JSZip();
  const photoRefs: BackupPhotoRef[] = [];

  if (options.includePhotos) {
    // 1. Company logo
    const companyLogo = parseImageDataUri(bundle.settings.general.company_logo_url);
    if (companyLogo) {
      const zipPath = `photos/company/company_logo.${companyLogo.ext}`;
      zip.file(zipPath, companyLogo.buffer);
      photoRefs.push({
        zipPath,
        target: 'company_logo',
        mimeType: companyLogo.mimeType,
      });
    }

    // 2. Worker carnet photos
    for (const w of bundle.workers) {
      const parsed = parseImageDataUri(w.photo_url);
      if (parsed) {
        const zipPath = `photos/workers/worker_${w.id}_${slugSafe(w.employee_code, 'emp')}.${parsed.ext}`;
        zip.file(zipPath, parsed.buffer);
        photoRefs.push({
          zipPath,
          target: 'worker',
          id: w.id,
          code: w.employee_code,
          mimeType: parsed.mimeType,
        });
      }
    }

    // 3. Fleet unit photos
    for (const u of bundle.fleetUnits) {
      const parsed = parseImageDataUri(u.image_url);
      if (parsed) {
        const zipPath = `photos/fleet/fleet_${u.id}_${slugSafe(u.internal_code, 'unit')}.${parsed.ext}`;
        zip.file(zipPath, parsed.buffer);
        photoRefs.push({
          zipPath,
          target: 'fleet',
          id: u.id,
          code: u.internal_code,
          mimeType: parsed.mimeType,
        });
      }
    }

    // 4. Work center maps
    const centerMaps = bundle.settings.general.work_center_maps ?? [];
    centerMaps.forEach((m, idx) => {
      const parsed = parseImageDataUri(m.photo_url);
      if (parsed) {
        const zipPath = `photos/maps/work_center_${idx + 1}_${slugSafe(m.work_center, 'center')}.${parsed.ext}`;
        zip.file(zipPath, parsed.buffer);
        photoRefs.push({
          zipPath,
          target: 'work_center_map',
          name: m.work_center,
          mimeType: parsed.mimeType,
        });
      }
    });

    // 5. Stockpile zone maps
    const stockMaps = bundle.settings.inventory.stockpile_zone_maps ?? [];
    stockMaps.forEach((m, idx) => {
      const parsed = parseImageDataUri(m.photo_url);
      if (parsed) {
        const zipPath = `photos/maps/stockpile_zone_${idx + 1}_${slugSafe(m.stockpile_zone, 'zone')}.${parsed.ext}`;
        zip.file(zipPath, parsed.buffer);
        photoRefs.push({
          zipPath,
          target: 'stockpile_zone_map',
          name: m.stockpile_zone,
          mimeType: parsed.mimeType,
        });
      }
    });

    // 6. Static local images from public/images and public/assets
    const publicDir = path.resolve(process.cwd(), 'public');
    const staticImgs = [
      ...(await collectPublicStaticImages(publicDir, 'images')),
      ...(await collectPublicStaticImages(publicDir, 'assets')),
    ];
    for (const st of staticImgs) {
      const zipPath = `photos/static/${st.relPath}`;
      zip.file(zipPath, st.buffer);
      photoRefs.push({
        zipPath,
        target: 'static_asset',
        name: `/${st.relPath}`,
        mimeType: st.mimeType,
      });
    }
  }

  if (options.includeData) {
    const dataPayload = {
      stockpiles: bundle.stockpiles,
      stockMovements: bundle.stockMovements,
      productionLogs: bundle.productionLogs,
      fleetUnits: bundle.fleetUnits.map((u) => ({
        ...u,
        image_url: stripDataUriIfExcluded(u.image_url, options.includePhotos),
      })),
      maintenanceTasks: bundle.maintenanceTasks,
      complianceDeadlines: bundle.complianceDeadlines,
      fuelMileageLogs: bundle.fuelMileageLogs,
      workers: bundle.workers.map((w) => ({
        ...w,
        photo_url: stripDataUriIfExcluded(w.photo_url, options.includePhotos),
      })),
      attendanceLogs: bundle.attendanceLogs,
      appUsers: bundle.appUsers,
      userPasswordHashes: bundle.userPasswordHashes,
      workerPinHashes: bundle.workerPinHashes,
    };
    zip.file('data/erp_data.json', JSON.stringify(dataPayload, null, 2));
  }

  if (options.includeConfig) {
    const configPayload: ErpSettings = {
      ...bundle.settings,
      general: {
        ...bundle.settings.general,
        company_logo_url: stripDataUriIfExcluded(
          bundle.settings.general.company_logo_url,
          options.includePhotos,
        ),
        work_center_maps: (bundle.settings.general.work_center_maps ?? []).map((m) => ({
          ...m,
          photo_url: stripDataUriIfExcluded(m.photo_url, options.includePhotos),
        })),
      },
      inventory: {
        ...bundle.settings.inventory,
        stockpile_zone_maps: (bundle.settings.inventory.stockpile_zone_maps ?? []).map((m) => ({
          ...m,
          photo_url: stripDataUriIfExcluded(m.photo_url, options.includePhotos),
        })),
      },
    };
    zip.file('config/settings.json', JSON.stringify(configPayload, null, 2));
  }

  const sqlScript = [
    `-- ${DEFAULT_APP_NAME} (${DEFAULT_APP_VERSION}) - Esquema SQL MariaDB`,
    `-- Exportado: ${bundle.exportedAt}`,
    '',
    ...MARIADB_TABLES.map((t) => `-- ${t.label}\n${t.ddl};\n`),
  ].join('\n');
  zip.file('database/schema_mariadb.sql', sqlScript);

  const manifest: BackupManifest = {
    format: 'minetrace-erp-backup-v1',
    appName: DEFAULT_APP_NAME,
    appVersion: DEFAULT_APP_VERSION,
    exportedAt: bundle.exportedAt,
    exportedBy: options.exportedBy,
    storageEngine: bundle.storageEngine,
    includes: {
      data: options.includeData,
      photos: options.includePhotos,
      config: options.includeConfig,
      schema: true,
    },
    counts: {
      stockpiles: options.includeData ? bundle.stockpiles.length : 0,
      stockMovements: options.includeData ? bundle.stockMovements.length : 0,
      productionLogs: options.includeData ? bundle.productionLogs.length : 0,
      fleetUnits: options.includeData ? bundle.fleetUnits.length : 0,
      maintenanceTasks: options.includeData ? bundle.maintenanceTasks.length : 0,
      complianceDeadlines: options.includeData ? bundle.complianceDeadlines.length : 0,
      fuelMileageLogs: options.includeData ? bundle.fuelMileageLogs.length : 0,
      workers: options.includeData ? bundle.workers.length : 0,
      attendanceLogs: options.includeData ? bundle.attendanceLogs.length : 0,
      appUsers: options.includeData ? bundle.appUsers.length : 0,
      photosCount: photoRefs.length,
    },
    photoRefs,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return { buffer, manifest };
}

export async function parseBackupZipBuffer(buffer: Buffer): Promise<{
  inspect: BackupInspectSummary;
  bundle: Partial<ErpBackupBundle>;
}> {
  if (buffer.length === 0) {
    throw new Error('El archivo ZIP está vacío.');
  }
  if (buffer.length > MAX_BACKUP_ZIP_BYTES) {
    throw new Error('El archivo ZIP supera el límite máximo permitido de 60 MB.');
  }

  const zip = await JSZip.loadAsync(buffer);
  const allEntries = Object.values(zip.files);
  if (allEntries.length > MAX_ZIP_ENTRIES) {
    throw new Error('El archivo ZIP contiene demasiadas entradas.');
  }

  let totalUncompressed = 0;
  async function readEntryBuffer(entryPath: string): Promise<Buffer | null> {
    const file = zip.file(entryPath);
    if (!file || file.dir) return null;
    assertSafeZipEntryPath(file.name);
    const data = await file.async('nodebuffer');
    totalUncompressed += data.length;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('El contenido descomprimido supera el límite de seguridad de 120 MB.');
    }
    return data;
  }

  for (const entry of allEntries) {
    assertSafeZipEntryPath(entry.name);
  }

  let manifest: Partial<BackupManifest> | null = null;
  const manifestBuf = await readEntryBuffer('manifest.json');
  if (manifestBuf) {
    try {
      manifest = JSON.parse(manifestBuf.toString('utf8')) as Partial<BackupManifest>;
    } catch {
      throw new Error('El archivo manifest.json dentro del ZIP no tiene un formato JSON válido.');
    }
  }

  let parsedData: Partial<ErpBackupBundle> = {};
  const dataBuf = await readEntryBuffer('data/erp_data.json');
  if (dataBuf) {
    try {
      const rawData = JSON.parse(dataBuf.toString('utf8')) as Record<string, unknown>;
      if (!rawData || typeof rawData !== 'object') {
        throw new Error('Contenido inválido');
      }
      parsedData = {
        stockpiles: Array.isArray(rawData.stockpiles) ? rawData.stockpiles : undefined,
        stockMovements: Array.isArray(rawData.stockMovements) ? rawData.stockMovements : undefined,
        productionLogs: Array.isArray(rawData.productionLogs) ? rawData.productionLogs : undefined,
        fleetUnits: Array.isArray(rawData.fleetUnits) ? rawData.fleetUnits : undefined,
        maintenanceTasks: Array.isArray(rawData.maintenanceTasks)
          ? rawData.maintenanceTasks
          : undefined,
        complianceDeadlines: Array.isArray(rawData.complianceDeadlines)
          ? rawData.complianceDeadlines
          : undefined,
        fuelMileageLogs: Array.isArray(rawData.fuelMileageLogs)
          ? rawData.fuelMileageLogs
          : undefined,
        workers: Array.isArray(rawData.workers) ? rawData.workers : undefined,
        attendanceLogs: Array.isArray(rawData.attendanceLogs) ? rawData.attendanceLogs : undefined,
        appUsers: Array.isArray(rawData.appUsers) ? rawData.appUsers : undefined,
        userPasswordHashes:
          rawData.userPasswordHashes && typeof rawData.userPasswordHashes === 'object'
            ? (rawData.userPasswordHashes as Record<number, string>)
            : undefined,
        workerPinHashes:
          rawData.workerPinHashes && typeof rawData.workerPinHashes === 'object'
            ? (rawData.workerPinHashes as Record<number, string>)
            : undefined,
      };
    } catch {
      throw new Error('El archivo data/erp_data.json dentro del ZIP está dañado o no es válido.');
    }
  }

  let parsedSettings: ErpSettings | undefined;
  const configBuf = await readEntryBuffer('config/settings.json');
  if (configBuf) {
    try {
      const rawCfg = JSON.parse(configBuf.toString('utf8')) as ErpSettings;
      if (rawCfg && typeof rawCfg === 'object') {
        parsedSettings = rawCfg;
      }
    } catch {
      throw new Error('El archivo config/settings.json dentro del ZIP no es válido.');
    }
  }

  // Reconstruct binary photos from photos/ directory back into data URIs
  let photoFilesCount = 0;
  const photoRefs = Array.isArray(manifest?.photoRefs) ? manifest.photoRefs : [];

  for (const ref of photoRefs) {
    if (!ref || typeof ref.zipPath !== 'string' || !ref.zipPath.startsWith('photos/')) continue;
    if (ref.target === 'static_asset') {
      photoFilesCount++;
      continue;
    }
    const imgBuf = await readEntryBuffer(ref.zipPath);
    if (!imgBuf) continue;
    const detectedMime = detectAllowedImageMime(ref.zipPath, imgBuf);
    if (!detectedMime) continue;
    photoFilesCount++;
    const dataUri = `data:${detectedMime};base64,${imgBuf.toString('base64')}`;

    if (ref.target === 'company_logo') {
      if (!parsedSettings) {
        parsedSettings = { general: {} } as ErpSettings;
      }
      parsedSettings.general = {
        ...parsedSettings.general,
        company_logo_url: dataUri,
      };
    } else if (ref.target === 'worker') {
      if (!parsedData.workers) parsedData.workers = [];
      const existing = parsedData.workers.find(
        (w) => (ref.id !== undefined && w.id === ref.id) || (ref.code && w.employee_code === ref.code),
      );
      if (existing) {
        existing.photo_url = dataUri;
      } else if (ref.id !== undefined || ref.code) {
        parsedData.workers.push({
          id: ref.id ?? 0,
          employee_code: ref.code ?? '',
          full_name: '',
          role_type: 'planta',
          work_center: '',
          scheduled_shift: '',
          daily_contract_hours: 8,
          photo_url: dataUri,
          active: true,
          status: 'activo',
        });
      }
    } else if (ref.target === 'fleet') {
      if (!parsedData.fleetUnits) parsedData.fleetUnits = [];
      const existing = parsedData.fleetUnits.find(
        (u) => (ref.id !== undefined && u.id === ref.id) || (ref.code && u.internal_code === ref.code),
      );
      if (existing) {
        existing.image_url = dataUri;
      } else if (ref.id !== undefined || ref.code) {
        parsedData.fleetUnits.push({
          id: ref.id ?? 0,
          internal_code: ref.code ?? '',
          category: 'maquina',
          brand_model: '',
          license_plate: '',
          vin_chassis: '',
          year: 2024,
          assigned_driver: '',
          quarry_zone: '',
          status: 'operativo',
          current_km: 0,
          current_hours: 0,
          fuel_type: 'Gasóleo B',
          acquisition_date: '2024-01-01',
          image_url: dataUri,
          daily_notes: '',
          updated_at: '',
        });
      }
    } else if (ref.target === 'work_center_map' && ref.name) {
      if (!parsedSettings) parsedSettings = {} as ErpSettings;
      if (!parsedSettings.general) parsedSettings.general = {} as ErpSettings['general'];
      const maps = parsedSettings.general.work_center_maps ?? [];
      const match = maps.find((m) => m.work_center === ref.name);
      if (match) {
        match.photo_url = dataUri;
      } else {
        maps.push({
          work_center: ref.name,
          photo_url: dataUri,
          zones: [],
          worker_pins: [],
        });
        parsedSettings.general = { ...parsedSettings.general, work_center_maps: maps };
      }
    } else if (ref.target === 'stockpile_zone_map' && ref.name) {
      if (!parsedSettings) parsedSettings = {} as ErpSettings;
      if (!parsedSettings.inventory) parsedSettings.inventory = {} as ErpSettings['inventory'];
      const maps = parsedSettings.inventory.stockpile_zone_maps ?? [];
      const match = maps.find((m) => m.stockpile_zone === ref.name);
      if (match) {
        match.photo_url = dataUri;
      } else {
        maps.push({
          stockpile_zone: ref.name,
          photo_url: dataUri,
          polygons: [],
        });
        parsedSettings.inventory = { ...parsedSettings.inventory, stockpile_zone_maps: maps };
      }
    }
  }

  // Fallback count if zip had embedded data URLs in JSON without photoRefs
  if (photoFilesCount === 0) {
    if (parsedSettings?.general?.company_logo_url) photoFilesCount++;
    photoFilesCount += (parsedData.workers ?? []).filter((w) => Boolean(w.photo_url)).length;
    photoFilesCount += (parsedData.fleetUnits ?? []).filter((u) => Boolean(u.image_url)).length;
  }

  const hasData = Boolean(dataBuf);
  const hasConfig = Boolean(configBuf);
  const hasPhotos =
    photoFilesCount > 0 ||
    allEntries.some((e) => !e.dir && e.name.startsWith('photos/') && !e.name.startsWith('photos/static/'));

  if (!hasData && !hasConfig && !hasPhotos) {
    throw new Error(
      'El archivo ZIP no contiene datos válidos de MINETRACE (data/erp_data.json, config/settings.json o photos/).',
    );
  }

  const counts = {
    stockpiles: parsedData.stockpiles?.length ?? 0,
    stockMovements: parsedData.stockMovements?.length ?? 0,
    productionLogs: parsedData.productionLogs?.length ?? 0,
    fleetUnits: parsedData.fleetUnits?.length ?? 0,
    maintenanceTasks: parsedData.maintenanceTasks?.length ?? 0,
    complianceDeadlines: parsedData.complianceDeadlines?.length ?? 0,
    fuelMileageLogs: parsedData.fuelMileageLogs?.length ?? 0,
    workers: parsedData.workers?.length ?? 0,
    attendanceLogs: parsedData.attendanceLogs?.length ?? 0,
    appUsers: parsedData.appUsers?.length ?? 0,
    photosCount: photoFilesCount,
  };

  const inspect: BackupInspectSummary = {
    format: manifest?.format || 'minetrace-erp-backup-v1',
    appName: manifest?.appName || DEFAULT_APP_NAME,
    appVersion: manifest?.appVersion || DEFAULT_APP_VERSION,
    exportedAt: manifest?.exportedAt || '',
    exportedBy: manifest?.exportedBy || 'admin',
    storageEngine: manifest?.storageEngine || 'desconocido',
    hasData,
    hasPhotos,
    hasConfig,
    counts,
  };

  return {
    inspect,
    bundle: {
      ...parsedData,
      settings: parsedSettings,
    },
  };
}
