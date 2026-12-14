import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { StoredAccount } from './account-storage.js';
import { loadMessageAttachment } from './attachment-files.js';
import { resolveMailSecret } from './mail-runtime.js';

export const attachmentArgs = z.object({
  attachmentIndex: z.number().int().nonnegative(),
  format: z.enum(['file', 'text', 'base64']).default('file'),
  offset: z.number().int().nonnegative().default(0),
});

// Keep one download per client so paging doesn't fetch the whole MIME message again.
export function attachmentReader(directory: string, allowed: () => boolean) {
  let cached: { key: string; content: Buffer; file?: string } | undefined;
  let expiry: NodeJS.Timeout | undefined;
  let busy = false;
  function clear() {
    clearTimeout(expiry);
    if (cached?.file) void rm(cached.file, { force: true }).catch(() => {});
    cached = undefined;
  }
  async function read(
    owner: StoredAccount,
    folderPath: string,
    uid: number,
    messageId: string | null,
    filename: string,
    { attachmentIndex, format, offset }: z.infer<typeof attachmentArgs>,
  ) {
    if (busy || !allowed()) throw new Error('Unavailable');
    busy = true;
    try {
      const key = JSON.stringify([owner.id, folderPath, uid, messageId, attachmentIndex]);
      if (cached?.key !== key) {
        clear();
        const password = await resolveMailSecret(owner);
        if (!allowed()) throw new Error('Unavailable');
        const { content } = await loadMessageAttachment(
          owner,
          password,
          folderPath,
          uid,
          attachmentIndex,
          messageId,
        );
        if (!allowed() || content.length > 25 * 1024 * 1024) throw new Error('Unavailable');
        cached = { key, content };
      }
      clearTimeout(expiry);
      expiry = setTimeout(clear, 15 * 60_000);
      const entry = cached;
      const size = entry.content.length;
      if (format === 'file') {
        if (!entry.file) {
          const extension = path.extname(filename).toLowerCase();
          const suffix = /^\.(pdf|png|jpe?g|gif|webp|txt|csv|docx|xlsx|pptx)$/.test(extension)
            ? extension
            : '.bin';
          const file = path.join(directory, randomUUID() + suffix);
          try {
            await writeFile(file, entry.content, { flag: 'wx', mode: 0o600 });
            if (!allowed() || cached !== entry) throw new Error('Unavailable');
            entry.file = file;
          } catch (error) {
            await rm(file, { force: true }).catch(() => {});
            throw error;
          }
        }
        return { filename, size, format, path: entry.file };
      }
      const end = Math.min(size, offset + 12_000);
      const bytes = entry.content.subarray(offset, end);
      if (format === 'base64') {
        return {
          filename,
          size,
          format,
          data: bytes.toString('base64'),
          nextOffset: end < size ? end : null,
        };
      }
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      const data = decoder.decode(bytes, { stream: end < size });
      return {
        filename,
        size,
        format,
        data,
        nextOffset: end < size ? offset + Buffer.byteLength(data) : null,
      };
    } finally {
      busy = false;
    }
  }
  return { read, clear };
}
