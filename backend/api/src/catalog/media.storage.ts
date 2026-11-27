import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { AppError } from '@bizgo/shared';
import { APP_CONFIG, type AppConfig } from '../config/env';

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;

export type ImageKind = {
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
};

/** Detect the real image type from magic bytes. The client-declared MIME type / file name is never trusted. */
export function sniffImage(buf: Buffer): ImageKind | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { ext: 'jpg', mime: 'image/jpeg' };
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return { ext: 'png', mime: 'image/png' };
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return { ext: 'webp', mime: 'image/webp' };
  return null;
}

const FILE_RE = /^[a-f0-9]{64}\.(jpg|png|webp)$/;
const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** Public key prefix stored in `product_media.storage_key` for uploaded files. */
export const UPLOAD_PREFIX = '/media/';

/**
 * Local-disk driver for uploaded product images (single-node / dev). Files are content-addressed
 * (`<sha256>.<ext>`), immutable and public by design (public catalogue imagery, ADR-0012).
 * An S3 driver replaces this class behind the same four methods; see ADR-0017.
 */
@Injectable()
export class MediaStorage {
  private readonly dir: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.dir = path.resolve(config.MEDIA_DIR ?? path.join(process.cwd(), '.media-data'));
  }

  /** Validate and persist; returns the storage key to put in `product_media`. */
  async save(buf: Buffer): Promise<{ key: string; file: string; size: number }> {
    if (buf.length === 0) throw new AppError('VALIDATION_ERROR', 'Tệp ảnh rỗng.');
    if (buf.length > MEDIA_MAX_BYTES) throw new AppError('VALIDATION_ERROR', 'Ảnh vượt quá 5 MB.');
    const kind = sniffImage(buf);
    if (!kind) throw new AppError('VALIDATION_ERROR', 'Chỉ nhận ảnh JPEG, PNG hoặc WebP hợp lệ.');
    const file = `${createHash('sha256').update(buf).digest('hex')}.${kind.ext}`;
    await mkdir(this.dir, { recursive: true });
    const target = path.join(this.dir, file);
    const exists = await stat(target).then(
      () => true,
      () => false,
    );
    if (!exists) {
      const tmp = `${target}.${process.pid}.tmp`;
      await writeFile(tmp, buf, { mode: 0o644 });
      await rename(tmp, target);
    }
    return { key: `${UPLOAD_PREFIX}${file}`, file, size: buf.length };
  }

  isUploadKey(key: string): boolean {
    return key.startsWith(UPLOAD_PREFIX) && FILE_RE.test(key.slice(UPLOAD_PREFIX.length));
  }

  /** Streams a stored file; null when the name is not a valid content hash or the file is missing. */
  async open(file: string): Promise<{ stream: Readable; mime: string; size: number } | null> {
    if (!FILE_RE.test(file)) return null; // also blocks path traversal
    const target = path.join(this.dir, file);
    const s = await stat(target).catch(() => null);
    if (!s?.isFile()) return null;
    return {
      stream: createReadStream(target),
      mime: MIME[file.slice(file.lastIndexOf('.') + 1)] ?? 'application/octet-stream',
      size: s.size,
    };
  }

  /** Remove an uploaded file; callers must first make sure no other row references it. */
  async remove(key: string): Promise<void> {
    if (!this.isUploadKey(key)) return;
    await rm(path.join(this.dir, key.slice(UPLOAD_PREFIX.length)), { force: true });
  }

  /** Test/ops helper. */
  async list(): Promise<string[]> {
    return readdir(this.dir).catch(() => []);
  }
}
