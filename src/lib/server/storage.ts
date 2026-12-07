import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '$env/dynamic/private';
import { getActiveTenant } from '$lib/server/local-db';

export type UploadFolder = 'logos' | 'receipts' | 'branding' | 'articulos';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export function getUploadsBaseDir(): string {
  const configured = env.UPLOADS_DIR?.trim();
  return configured ? path.resolve(configured) : path.resolve('uploads');
}

function getTenantUploadDir(folder: UploadFolder): string {
  const baseDir = getUploadsBaseDir();
  if (folder === 'logos') {
    return path.join(baseDir, folder);
  }
  const code = getActiveTenant()?.companyCode?.trim().toLowerCase() || '';
  const safeCode = code.replace(/[^a-z0-9._-]/g, '_');
  if (!safeCode || safeCode === 'default') {
    return path.join(baseDir, folder);
  }
  return path.join(baseDir, safeCode, folder);
}

export function isValidUploadFolder(folder: string): folder is UploadFolder {
  return folder === 'logos' || folder === 'receipts' || folder === 'branding' || folder === 'articulos';
}

export function isSafeUploadFilename(filename: string): boolean {
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return false;
  }
  return /^[a-zA-Z0-9._-]+$/.test(filename);
}

export function getContentTypeFromFilename(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.pdf') return 'application/pdf';
  return 'application/octet-stream';
}

/**
 * Guarda un archivo subido en el almacenamiento local en disco y retorna la ruta pública interna.
 */
export async function saveLocalUpload(file: File, folder: UploadFolder): Promise<string> {
  if (!file || file.size <= 0) {
    throw new Error('El archivo está vacío o es inválido.');
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('El archivo excede el tamaño máximo permitido de 5 MB.');
  }

  const mime = (file.type || '').toLowerCase().trim();
  if (folder === 'logos' && mime === 'application/pdf') {
    throw new Error('El logo debe ser una imagen PNG, JPG o WebP.');
  }

  const ext = ALLOWED_MIME_EXT[mime];
  if (!ext) {
    const allowedText = folder === 'receipts' ? 'PNG, JPG, WebP o PDF' : 'PNG, JPG o WebP';
    throw new Error(`Formato de archivo no permitido (${mime || 'desconocido'}). Usa ${allowedText}.`);
  }

  const targetDir = getTenantUploadDir(folder);
  await fs.mkdir(targetDir, { recursive: true });

  const filename = `${crypto.randomUUID()}.${ext}`;
  const fullPath = path.join(targetDir, filename);
  const buffer = Buffer.from(await file.arrayBuffer());

  await fs.writeFile(fullPath, buffer);
  return `/api/uploads/${folder}/${filename}`;
}

export async function readLocalUpload(folder: UploadFolder, filename: string): Promise<{ data: Buffer; contentType: string } | null> {
  if (!isSafeUploadFilename(filename)) {
    return null;
  }
  const primaryDir = getTenantUploadDir(folder);
  const fallbackDir = path.join(getUploadsBaseDir(), folder);
  const candidates = primaryDir === fallbackDir ? [primaryDir] : [primaryDir, fallbackDir];

  for (const dir of candidates) {
    const fullPath = path.join(dir, filename);
    try {
      const data = await fs.readFile(fullPath);
      return {
        data,
        contentType: getContentTypeFromFilename(filename),
      };
    } catch (err: any) {
      if (err?.code === 'ENOENT') continue;
      throw err;
    }
  }

  if ((folder === 'receipts' || folder === 'branding') && getActiveTenant()?.isPlatformOwner) {
    try {
      const baseDir = getUploadsBaseDir();
      const entries = await fs.readdir(baseDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const candidatePath = path.join(baseDir, entry.name, folder, filename);
        try {
          const data = await fs.readFile(candidatePath);
          return {
            data,
            contentType: getContentTypeFromFilename(filename),
          };
        } catch (err: any) {
          if (err?.code === 'ENOENT') continue;
          throw err;
        }
      }
    } catch {
      // Ignorar errores leyendo subdirectorios
    }
  }

  return null;
}
