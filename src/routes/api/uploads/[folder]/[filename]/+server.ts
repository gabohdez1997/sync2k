import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
  isSafeUploadFilename,
  isValidUploadFolder,
  readLocalUpload,
} from '$lib/server/storage';

export const GET: RequestHandler = async ({ params, locals }) => {
  const { folder, filename } = params;

  if (!isValidUploadFolder(folder) || !isSafeUploadFilename(filename)) {
    error(400, { message: 'Ruta de archivo inválida.' });
  }

  if (folder === 'receipts' && !locals.profile) {
    error(401, { message: 'Debes iniciar sesión para ver comprobantes.' });
  }

  const file = await readLocalUpload(folder, filename);
  if (!file) {
    error(404, { message: 'Archivo no encontrado.' });
  }

  return new Response(new Uint8Array(file.data), {
    status: 200,
    headers: {
      'Content-Type': file.contentType,
      'Cache-Control': folder === 'logos' ? 'public, max-age=86400' : 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
