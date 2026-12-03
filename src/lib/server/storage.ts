import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '$env/dynamic/private';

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

  const targetDir = path.join(getUploadsBaseDir(), folder);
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
  const fullPath = path.join(getUploadsBaseDir(), folder, filename);
  try {
    const data = await fs.readFile(fullPath);
    return {
      data,
      contentType: getContentTypeFromFilename(filename),
    };
  } catch (err: any) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}
