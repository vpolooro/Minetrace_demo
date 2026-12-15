'use client';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB raw upload cap

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Formato de imagen no válido.'));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Processes an uploaded worker photo into a crisp 3:4 passport-style ("tipo carnet")
 * portrait JPEG data URL (300x400px), center-cropped for uniform ID cards.
 */
export async function processWorkerCarnetPhoto(file: File): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Formato no compatible. Use JPG, PNG o WebP.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('La imagen supera el límite de 5 MB.');
  }

  const img = await loadImageFromFile(file);
  const targetW = 300;
  const targetH = 400; // 3:4 passport / carnet ratio
  const targetRatio = targetW / targetH;
  const srcRatio = img.width / img.height;

  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (srcRatio > targetRatio) {
    sw = img.height * targetRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / targetRatio;
    // Slight upward bias so faces stay centered in passport framing
    sy = Math.max(0, (img.height - sh) * 0.25);
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo procesar la imagen en el navegador.');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

  return canvas.toDataURL('image/jpeg', 0.86);
}

/**
 * Processes an uploaded application logo preserving transparency (PNG) and aspect ratio,
 * scaled neatly within 420x160px for crisp headers and login screens.
 */
export async function processAppLogoImage(file: File): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Formato no compatible. Use PNG, JPG o WebP.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('El logotipo supera el límite de 5 MB.');
  }

  const img = await loadImageFromFile(file);
  const maxW = 420;
  const maxH = 160;
  const scale = Math.min(1, maxW / img.width, maxH / img.height);
  const outW = Math.max(1, Math.round(img.width * scale));
  const outH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo procesar el logotipo en el navegador.');

  ctx.clearRect(0, 0, outW, outH);
  ctx.drawImage(img, 0, 0, outW, outH);

  return file.type === 'image/jpeg'
    ? canvas.toDataURL('image/jpeg', 0.9)
    : canvas.toDataURL('image/png');
}
