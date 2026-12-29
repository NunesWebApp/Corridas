/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface RunPhoto {
  id: string;
  runId: string;
  dataUrl: string;
  createdAt: number;
  name?: string;
}

const DB_NAME = 'corridas_de_rua_photos_db';
const DB_VERSION = 2;
const STORE_NAME = 'photos';
const META_STORE_NAME = 'meta';
const AVATAR_META_KEY = 'profile_avatar';

function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Armazenamento local de fotos indisponível neste navegador.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('runId', 'runId', { unique: false });
      }
      if (!db.objectStoreNames.contains(META_STORE_NAME)) {
        db.createObjectStore(META_STORE_NAME, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Não foi possível abrir o banco de fotos.'));
  });
}

export async function getAllPhotos(): Promise<RunPhoto[]> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const list = Array.isArray(req.result) ? (req.result as RunPhoto[]) : [];
      list.sort((a, b) => a.createdAt - b.createdAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error || new Error('Erro ao carregar fotos.'));
    tx.oncomplete = () => db.close();
  });
}

export async function savePhotos(photos: RunPhoto[]): Promise<void> {
  if (photos.length === 0) return;
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const p of photos) {
      store.put(p);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Erro ao salvar fotos.'));
    };
  });
}

export async function deletePhotosByIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Erro ao excluir fotos.'));
    };
  });
}

export async function deletePhotosByRunId(runId: string): Promise<void> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('runId');
    const req = index.getAllKeys(runId);
    req.onsuccess = () => {
      const keys = req.result || [];
      for (const k of keys) {
        store.delete(k);
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Erro ao remover fotos da corrida.'));
    };
  });
}

export async function replaceAllPhotos(photos: RunPhoto[]): Promise<void> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    for (const p of photos) {
      store.put(p);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Erro ao restaurar fotos.'));
    };
  });
}

export async function mergePhotos(photos: RunPhoto[]): Promise<void> {
  if (photos.length === 0) return;
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const p of photos) {
      const getReq = store.getKey(p.id);
      getReq.onsuccess = () => {
        if (getReq.result === undefined) {
          store.put(p);
        }
      };
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Erro ao mesclar fotos.'));
    };
  });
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
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE_NAME, 'readonly');
    const store = tx.objectStore(META_STORE_NAME);
    const req = store.get(AVATAR_META_KEY);
    req.onsuccess = () => {
      const val = req.result?.value;
      resolve(isSafeAvatarUrl(val) ? val : null);
    };
    req.onerror = () => reject(req.error || new Error('Erro ao carregar foto de perfil.'));
    tx.oncomplete = () => db.close();
  });
}

export async function saveProfileAvatar(avatarUrl: string): Promise<void> {
  if (!isSafeAvatarUrl(avatarUrl)) {
    throw new Error('Formato de foto de perfil inválido.');
  }
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE_NAME, 'readwrite');
    const store = tx.objectStore(META_STORE_NAME);
    store.put({ key: AVATAR_META_KEY, value: avatarUrl, updatedAt: Date.now() });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Erro ao salvar foto de perfil.'));
    };
  });
}

export async function deleteProfileAvatar(): Promise<void> {
  const db = await openPhotoDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE_NAME, 'readwrite');
    const store = tx.objectStore(META_STORE_NAME);
    store.delete(AVATAR_META_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Erro ao remover foto de perfil.'));
    };
  });
}

