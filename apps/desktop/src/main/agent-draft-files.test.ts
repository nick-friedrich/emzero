import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { expect, it, vi } from 'vitest';
import { draftFiles, draftHtml, draftUploads } from './agent-draft-files.js';
import { sanitizedMessageHtml } from './message-html.js';

const pixel = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

it('round-trips an attachment and an embedded image through MIME and a text edit', async () => {
  const { attachments, images } = draftUploads().resolve({
    attachments: [{ filename: 'notes.txt', base64: 'YWJj' }],
    inlineImages: [{ base64: pixel, alt: '" onerror="bad' }],
  });
  const text = '<script>bad</script>\n& more';
  const html = draftHtml(text, images);
  expect(html).toContain('&lt;script&gt;bad&lt;/script&gt;<br />&amp; more');
  expect(html).not.toContain(' onerror="');
  const compiler = nodemailer.createTransport({ streamTransport: true, buffer: true });
  const compiled = await compiler.sendMail({ text, html, attachments, attachDataUrls: true });
  const parsed = await simpleParser(compiled.message);
  expect(parsed.attachments.find((file) => !file.related)?.content.toString()).toBe('abc');
  expect(parsed.attachments.find((file) => file.related)?.content.toString('base64')).toBe(pixel);
  const restored = sanitizedMessageHtml(parsed.html || false);
  const edited = draftHtml('Updated', undefined, restored);
  expect(edited).toContain(`data:image/gif;base64,${pixel}`);
  expect(edited).not.toContain('script');
  expect(draftHtml('Updated', [], restored)).toBeUndefined();
});

it('rejects paths, invalid base64, ambiguous sources and unsupported images', () => {
  const uploads = draftUploads();
  for (const filename of ['../file', 'a\\b', 'a\r\nb']) {
    expect(draftFiles.safeParse({ attachments: [{ filename, base64: pixel }] }).success).toBe(false);
  }
  expect(() => uploads.resolve({ attachments: [{ filename: 'a', base64: 'bad!' }] })).toThrow(/base64/);
  expect(() => uploads.resolve({ inlineImages: [{ base64: pixel, uploadId: 'other' }] })).toThrow(/exactly one/);
  expect(() => uploads.resolve({ inlineImages: [{ base64: 'YWJj' }] })).toThrow(/PNG/);
});

it('scopes uploads to a session, enforces offsets and releases consumed or idle bytes', () => {
  vi.useFakeTimers();
  try {
    const uploads = draftUploads();
    const { uploadId, nextOffset } = uploads.append({ base64: 'YWJj', offset: 0 });
    const args = { attachments: [{ filename: 'file.txt', uploadId }] };
    expect(() => draftUploads().resolve(args)).toThrow(/unavailable/);
    expect(() => uploads.append({ uploadId, offset: 0, base64: 'ZA==' })).toThrow(/offset/);
    uploads.append({ uploadId, offset: nextOffset, base64: 'ZA==' });
    const staged = uploads.resolve(args);
    expect(staged.attachments?.[0].content.toString()).toBe('abcd');
    staged.release();
    expect(() => uploads.resolve(args)).toThrow(/unavailable/);
    const other = uploads.append({ base64: pixel, offset: 0 });
    vi.advanceTimersByTime(15 * 60_000);
    expect(() => uploads.resolve({ inlineImages: [other] })).toThrow(/unavailable/);
  } finally {
    vi.useRealTimers();
  }
});
