/**
 * Bill photos kept on the phone until their voucher is sent (ADR-0008, ADR-0020). Each photo is encrypted
 * with the app PIN before it is stored. The browser version uses IndexedDB (localStorage is far too small).
 */
import { decryptWithPin, type EncryptedEnvelope, encryptWithPin } from './pinCrypto.ts';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export type PhotoCheck = { ok: true } | { ok: false; code: 'UNSUPPORTED_MEDIA_TYPE' | 'FILE_TOO_LARGE' };

/** Same limits as the API, so a bad photo is refused on the phone before anything is stored. */
export function validatePhoto(contentType: string, sizeBytes: number): PhotoCheck {
  if (!ALLOWED_TYPES.includes(contentType)) return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE' };
  if (sizeBytes <= 0 || sizeBytes > MAX_PHOTO_BYTES) return { ok: false, code: 'FILE_TOO_LARGE' };
  return { ok: true };
}

export interface StoredPhoto {
  bytes: Uint8Array;
  contentType: string;
}

export interface PhotoVault {
  put(id: string, pin: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Null when there is no such photo; throws when the PIN is wrong. */
  get(id: string, pin: string): Promise<StoredPhoto | null>;
  remove(id: string): Promise<void>;
}

function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function fromB64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function seal(pin: string, bytes: Uint8Array, contentType: string): Promise<EncryptedEnvelope> {
  return encryptWithPin(pin, { contentType, dataB64: toB64(bytes) });
}

async function open(pin: string, envelope: EncryptedEnvelope): Promise<StoredPhoto> {
  const { contentType, dataB64 } = await decryptWithPin<{ contentType: string; dataB64: string }>(pin, envelope);
  return { bytes: fromB64(dataB64), contentType };
}

/** In-memory vault for tests. */
export function createMemoryVault(): PhotoVault & { rawFor(id: string): EncryptedEnvelope | undefined } {
  const rows = new Map<string, EncryptedEnvelope>();
  return {
    async put(id, pin, bytes, contentType) {
      rows.set(id, await seal(pin, bytes, contentType));
    },
    async get(id, pin) {
      const row = rows.get(id);
      return row ? open(pin, row) : null;
    },
    async remove(id) {
      rows.delete(id);
    },
    rawFor(id) {
      return rows.get(id);
    },
  };
}

const DB_NAME = 'hmsjd_staff_photos_v1';
const STORE = 'photos';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

/** Browser vault backed by IndexedDB. */
export function createIndexedDbVault(): PhotoVault {
  return {
    async put(id, pin, bytes, contentType) {
      const sealed = await seal(pin, bytes, contentType);
      await run('readwrite', (s) => s.put(sealed, id));
    },
    async get(id, pin) {
      const row = (await run('readonly', (s) => s.get(id))) as EncryptedEnvelope | undefined;
      return row ? open(pin, row) : null;
    },
    async remove(id) {
      await run('readwrite', (s) => s.delete(id));
    },
  };
}
