/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  idbDeleteKv,
  idbDeletePhotosByIds,
  idbDeletePhotosByRunId,
  idbGetAllPhotos,
  idbGetKv,
  idbMergePhotos,
  idbPutPhotos,
  idbReplaceAllPhotos,
  idbSetKv,
  migrateLegacyLocalStorageToIndexedDb,
} from '../lib/indexedDb';

export interface RunPhoto {
  id: string;
  runId: string;
  dataUrl: string;
  createdAt: number;
  name?: string;
}

const AVATAR_META_KEY = 'profile_avatar';

export async function getAllPhotos(): Promise<RunPhoto[]> {
  await migrateLegacyLocalStorageToIndexedDb();
  return idbGetAllPhotos();
}

export async function savePhotos(photos: RunPhoto[]): Promise<void> {
  if (photos.length === 0) return;
  await idbPutPhotos(photos);
}

export async function deletePhotosByIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await idbDeletePhotosByIds(ids);
}

export async function deletePhotosByRunId(runId: string): Promise<void> {
  await idbDeletePhotosByRunId(runId);
}

export async function replaceAllPhotos(photos: RunPhoto[]): Promise<void> {
  await idbReplaceAllPhotos(photos);
}

export async function mergePhotos(photos: RunPhoto[]): Promise<void> {
  if (photos.length === 0) return;
  await idbMergePhotos(photos);
}

export function groupPhotosByRun(photos: RunPhoto[]): Record<string, RunPhoto[]> {
  const grouped: Record<string, RunPhoto[]> = {};
  for (const p of photos) {
    if (!grouped[p.runId]) grouped[p.runId] = [];
    grouped[p.runId].push(p);
  }
  Object.keys(grouped).forEach(k => {
    grouped[k].sort((a, b) => a.createdAt - b.createdAt);
  });
  return grouped;
}

export async function compressImageToDataUrl(
  file: File,
  maxDimension = 1280,
  quality = 0.78
): Promise<string> {
  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Falha ao ler a imagem.'));
      reader.readAsDataURL(blob);
    });

  const drawScaled = (
    source: CanvasImageSource,
    srcW: number,
    srcH: number
  ): string => {
    let targetW = srcW;
    let targetH = srcH;
    if (srcW > maxDimension || srcH > maxDimension) {
      if (srcW >= srcH) {
        targetW = maxDimension;
        targetH = Math.max(1, Math.round((srcH * maxDimension) / srcW));
      } else {
        targetH = maxDimension;
        targetW = Math.max(1, Math.round((srcW * maxDimension) / srcH));
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Navegador não suporta processamento de imagem.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);

    return canvas.toDataURL('image/jpeg', quality);
  };

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      try {
        return drawScaled(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const rawUrl = await readAsDataUrl(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        resolve(drawScaled(img, img.naturalWidth || img.width, img.naturalHeight || img.height));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Arquivo de imagem inválido ou não suportado.'));
    img.src = rawUrl;
  });
}

export function isSafeAvatarUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function getProfileAvatar(): Promise<string | null> {
  await migrateLegacyLocalStorageToIndexedDb();
  const val = await idbGetKv<string>(AVATAR_META_KEY);
  return isSafeAvatarUrl(val) ? val : null;
}

export async function saveProfileAvatar(avatarUrl: string): Promise<void> {
  if (!isSafeAvatarUrl(avatarUrl)) {
    throw new Error('Formato de foto de perfil inválido.');
  }
  await idbSetKv(AVATAR_META_KEY, avatarUrl);
}

export async function deleteProfileAvatar(): Promise<void> {
  await idbDeleteKv(AVATAR_META_KEY);
}


