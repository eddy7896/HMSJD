import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Private object storage behind the API (ADR-0004, ADR-0015). Only `apps/api` holds storage access;
 * clients never get a storage address. The real adapter (S3, Mumbai) is chosen in P4-1 after the AWS check.
 */
export interface BlobStore {
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ bytes: Buffer; contentType: string } | null>;
}

export class InMemoryBlobStore implements BlobStore {
  private readonly blobs = new Map<string, { bytes: Buffer; contentType: string }>();

  async put(key: string, bytes: Buffer, contentType: string): Promise<void> {
    this.blobs.set(key, { bytes: Buffer.from(bytes), contentType });
  }

  async get(key: string): Promise<{ bytes: Buffer; contentType: string } | null> {
    const hit = this.blobs.get(key);
    return hit ? { bytes: Buffer.from(hit.bytes), contentType: hit.contentType } : null;
  }
}

const SAFE_KEY = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

/**
 * Local-disk store for development only. Keys are validated so a key can never leave the folder.
 */
export class LocalDiskBlobStore implements BlobStore {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  private pathFor(key: string): string {
    if (!SAFE_KEY.test(key)) throw new Error('Invalid blob key');
    return join(this.dir, `${key.replaceAll('/', '__')}`);
  }

  async put(key: string, bytes: Buffer, contentType: string): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const path = this.pathFor(key);
    // Whole-file writes: the type goes first and the bytes last, each through a temp file and a rename, so a
    // crash leaves either the old state or the complete new one. A half-written photo is never readable.
    const tmpType = `${path}.type.tmp`;
    const tmpBytes = `${path}.tmp`;
    await writeFile(tmpType, contentType);
    await rename(tmpType, `${path}.type`);
    await writeFile(tmpBytes, bytes);
    await rename(tmpBytes, path);
  }

  async get(key: string): Promise<{ bytes: Buffer; contentType: string } | null> {
    const path = this.pathFor(key);
    try {
      const [bytes, type] = await Promise.all([readFile(path), readFile(`${path}.type`, 'utf8')]);
      return { bytes, contentType: type };
    } catch {
      return null;
    }
  }
}
