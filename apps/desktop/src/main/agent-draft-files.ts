import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { outgoingHtml } from './outgoing-html.js';

export class DraftFileError extends Error {}

const MiB = 1024 * 1024;
const base64 = z.string().min(1).max(700_000).describe('Raw base64. For large files use upload_draft_file.');
const source = { base64: base64.optional(), uploadId: z.uuid().optional() };
export const uploadArgs = z.object({
  base64,
  uploadId: z.uuid().optional(),
  offset: z.number().int().nonnegative().default(0),
});
export const draftFiles = z.object({
  attachments: z.array(z.strictObject({
    filename: z.string().trim().min(1).max(255).refine((name) => /^(?!\.{1,2}$)[^/\\\p{Cc}]+$/u.test(name)),
    ...source,
  })).max(20).optional().describe('Files: filename and either base64 or uploadId. 25 MiB each, 50 MiB total.'),
  inlineImages: z.array(z.strictObject({
    ...source,
    alt: z.string().max(512).optional(),
  })).max(20).optional().describe('PNG, JPEG, GIF or WebP below the text. Supply base64 or uploadId. 5 MiB each, 20 MiB total.'),
});
export type DraftFiles = z.infer<typeof draftFiles>;

function decode(data: string) {
  const bytes = Buffer.from(data, 'base64');
  if (bytes.toString('base64') !== data) throw new DraftFileError('Use standard padded base64 without a data URL.');
  return bytes;
}

// Each stdio session owns its uploads. Offsets prevent retries from duplicating bytes.
export function draftUploads() {
  const files = new Map<string, { chunks: Buffer[]; size: number }>();
  let total = 0;
  let expiry: NodeJS.Timeout | undefined;
  function clear() {
    clearTimeout(expiry);
    files.clear();
    total = 0;
  }
  function append({ base64, uploadId, offset }: z.infer<typeof uploadArgs>) {
    const file = uploadId ? files.get(uploadId) : { chunks: [], size: 0 };
    if (!file || file.size !== offset) throw new DraftFileError('Unknown upload or wrong byte offset.');
    const bytes = decode(base64);
    if ((!uploadId && files.size >= 40) || file.size + bytes.length > 25 * MiB ||
        total + bytes.length > 70 * MiB || file.chunks.length >= 2048)
      throw new DraftFileError('Draft upload limit exceeded.');
    const id = uploadId ?? randomUUID();
    file.chunks.push(bytes);
    total += bytes.length;
    file.size += bytes.length;
    files.set(id, file);
    clearTimeout(expiry);
    expiry = setTimeout(clear, 15 * 60_000);
    expiry.unref();
    return { uploadId: id, nextOffset: file.size };
  }
  function resolve(input: DraftFiles) {
    const used = new Set<string>();
    function content({ base64, uploadId }: { base64?: string; uploadId?: string }, remaining: number) {
      if (Boolean(base64) === Boolean(uploadId)) throw new DraftFileError('Provide exactly one of base64 or uploadId.');
      const file = uploadId ? files.get(uploadId) : undefined;
      if (uploadId && !file) throw new DraftFileError('Upload unavailable. Upload the file again.');
      if (uploadId) used.add(uploadId);
      if (file && file.size > remaining) throw new DraftFileError('Draft files exceed the size limit.');
      const bytes = file ? Buffer.concat(file.chunks) : decode(base64!);
      if (bytes.length > remaining) throw new DraftFileError('Draft files exceed the size limit.');
      return bytes;
    }
    let remaining = 50 * MiB;
    const attachments = input.attachments?.map((item) => {
      const bytes = content(item, remaining);
      remaining -= bytes.length;
      return { filename: item.filename, content: bytes };
    });
    remaining = 20 * MiB;
    const images = input.inlineImages?.map((item) => {
      const bytes = content(item, Math.min(5 * MiB, remaining));
      remaining -= bytes.length;
      const type = imageType(bytes);
      return `<img src="data:image/${type};base64,${bytes.toString('base64')}" alt="${escapeHtml(item.alt ?? '')}" />`;
    });
    return {
      attachments,
      images,
      release() {
        for (const id of used) {
          total -= files.get(id)?.size ?? 0;
          files.delete(id);
        }
      },
    };
  }
  return { append, resolve, clear };
}

function imageType(bytes: Buffer) {
  const header = bytes.subarray(0, 12).toString('hex');
  if (header.startsWith('89504e470d0a1a0a')) return 'png';
  if (header.startsWith('ffd8ff')) return 'jpeg';
  if (/^47494638(37|39)61/.test(header)) return 'gif';
  if (/^52494646.{8}57454250/.test(header)) return 'webp';
  throw new DraftFileError('Expected a PNG, JPEG, GIF or WebP image.');
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function draftHtml(text: string, images?: string[], previousHtml?: string | null) {
  const tags = images ?? previousHtml?.match(/<img\b[^>]*>/gi) ?? [];
  if (!tags.length) return undefined;
  const body = escapeHtml(text).replace(/\r\n?|\n/g, '<br>');
  return outgoingHtml(`<div>${body}</div>${tags.map((tag) => `<div>${tag}</div>`).join('')}`);
}
