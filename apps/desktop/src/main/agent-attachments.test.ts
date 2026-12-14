import { expect, it, vi } from 'vitest';
import type { StoredAccount } from './account-storage.js';
import { attachmentReader } from './agent-attachments.js';
import { loadMessageAttachment } from './attachment-files.js';

vi.mock('./mail-runtime.js', () => ({ resolveMailSecret: async () => '' }));
vi.mock('./attachment-files.js', () => ({ loadMessageAttachment: vi.fn() }));

it('pages UTF-8 across a split character and rechecks access to cached bytes', async () => {
  const text = 'a'.repeat(11999) + '📬 mail';
  const content = Buffer.from(text);
  const filename = 'mail.txt';
  vi.mocked(loadMessageAttachment).mockResolvedValueOnce({ content, filename });
  let allowed = true;
  const reader = attachmentReader('', () => allowed);
  const read = (offset: number, format: 'text' | 'base64' = 'text') =>
    reader.read({ id: 'test' } as StoredAccount, 'INBOX', 1, null, filename, {
      attachmentIndex: 0,
      offset,
      format,
    });
  try {
    expect(await read(0)).toMatchObject({ data: 'a'.repeat(11999), nextOffset: 11999 });
    expect(await read(11999)).toMatchObject({ data: '📬 mail', nextOffset: null });
    expect(await read(0, 'base64')).toMatchObject({
      data: content.subarray(0, 12000).toString('base64'),
      nextOffset: 12000,
    });
    expect(await read(12000, 'base64')).toMatchObject({
      data: content.subarray(12000).toString('base64'),
      nextOffset: null,
    });
    allowed = false;
    await expect(read(0)).rejects.toThrow();
    expect(loadMessageAttachment).toHaveBeenCalledTimes(1);
  } finally {
    reader.clear();
  }
});
