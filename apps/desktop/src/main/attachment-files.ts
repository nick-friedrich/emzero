import { randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dialog, shell } from 'electron';
import type { ImapFlow } from 'imapflow';
import { simpleParser, type Attachment } from 'mailparser';
import type {
  AttachmentSaveResult,
  AttachmentSelectionResult,
  MailOutgoingAttachment,
} from '../shared/accounts.js';
import type { StoredAccount } from './account-storage.js';
import { demoAttachment } from './demo-mail.js';
import { demoModeEnabled } from './demo-profile.js';
import { parsedAddresses } from './message-reader.js';
import { closeImap, createImapClient, errorMessage, mailCache, resolveMailSecret } from './mail-runtime.js';
import { outgoingHtml } from './outgoing-html.js';

interface SelectedAttachment extends MailOutgoingAttachment {
  path?: string;
  content?: Buffer;
}

const maximumAttachmentCount = 20;
const maximumAttachmentSize = 25 * 1024 * 1024;
const maximumTotalSize = 50 * 1024 * 1024;
const selectedAttachments = new Map<string, SelectedAttachment>();
const savedAttachments = new Map<string, string>();

export async function loadMessageAttachment(
  account: StoredAccount,
  password: string,
  folderPath: string,
  uid: number,
  attachmentIndex: number,
  expectedMessageId?: string | null,
): Promise<{ filename: string; content: Buffer }> {
  if (demoModeEnabled()) return demoAttachment(account.id, folderPath, uid, attachmentIndex);
  const parsed = await fetchMessageFiles(account, password, folderPath, uid, expectedMessageId);
  const attachment = parsed[attachmentIndex];
  if (!attachment || attachment.related) throw new Error('This attachment is no longer available.');
  return {
    filename: path.basename(attachment.filename || 'attachment'),
    content: attachment.content,
  };
}

async function fetchMessageFiles(
  account: StoredAccount,
  password: string,
  folderPath: string,
  uid: number,
  expectedMessageId?: string | null,
) {
  let imap: ImapFlow | null = null;
  let lock: Awaited<ReturnType<ImapFlow['getMailboxLock']>> | null = null;
  try {
    imap = createImapClient(account, password, 30_000);
    await imap.connect();
    lock = await imap.getMailboxLock(folderPath, { readOnly: true });
    const fetched = await imap.fetchOne(uid, { source: true }, { uid: true });
    if (!fetched || !fetched.source) throw new Error('This message is no longer available.');
    const parsed = await simpleParser(fetched.source);
    if (expectedMessageId !== undefined && (parsed.messageId ?? null) !== expectedMessageId)
      throw new Error('The message has changed.');
    return parsed.attachments;
  } finally {
    lock?.release();
    await closeImap(imap);
  }
}

export async function retainedAgentFiles(account: StoredAccount, folderPath: string, uid: number, messageId: string) {
  if (demoModeEnabled()) {
    const body = mailCache().getMessageBody(account.id, folderPath, uid);
    if (body?.messageId !== messageId) throw new Error('Draft changed.');
    return body.attachments.flatMap((item, index) =>
      item.related ? [] : [demoAttachment(account.id, folderPath, uid, index)]);
  }
  const files = await fetchMessageFiles(account, await resolveMailSecret(account), folderPath, uid, messageId);
  return files.filter((file) => !file.related).map((file) => ({
    filename: path.basename(file.filename || 'attachment'),
    content: file.content,
  }));
}

export async function selectOutgoingAttachments(): Promise<AttachmentSelectionResult> {
  const result = await dialog.showOpenDialog({
    title: 'Attach files',
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled) return { ok: true, attachments: [] };
  if (result.filePaths.length > maximumAttachmentCount) {
    return { ok: false, attachments: [], message: 'Select no more than 20 files.' };
  }

  try {
    const attachments = await Promise.all(
      result.filePaths.map(async (filePath): Promise<SelectedAttachment> => {
        const details = await stat(filePath);
        if (!details.isFile()) throw new Error(`${path.basename(filePath)} is not a regular file.`);
        if (details.size > maximumAttachmentSize) {
          throw new Error(`${path.basename(filePath)} exceeds the 25 MB per-file limit.`);
        }
        return {
          id: randomUUID(),
          filename: path.basename(filePath),
          size: details.size,
          path: filePath,
        };
      }),
    );
    if (attachments.reduce((total, attachment) => total + attachment.size, 0) > maximumTotalSize) {
      return { ok: false, attachments: [], message: 'Selected files exceed 50 MB in total.' };
    }
    for (const attachment of attachments) selectedAttachments.set(attachment.id, attachment);
    while (selectedAttachments.size > 200) {
      const oldestId = selectedAttachments.keys().next().value;
      if (oldestId) selectedAttachments.delete(oldestId);
      else break;
    }
    return {
      ok: true,
      attachments: attachments.map(({ id, filename, size }) => ({ id, filename, size })),
    };
  } catch (error) {
    return { ok: false, attachments: [], message: errorMessage(error, '') };
  }
}

/** Register files dropped or pasted into a composer; their bytes come from the renderer, never a path. */
export function addDroppedAttachments(files: unknown): AttachmentSelectionResult {
  if (!Array.isArray(files) || files.length === 0 || files.length > maximumAttachmentCount) {
    return { ok: false, attachments: [], message: 'Attach no more than 20 files.' };
  }
  const attachments: SelectedAttachment[] = [];
  let total = 0;
  for (const file of files as unknown[]) {
    if (!file || typeof file !== 'object') return { ok: false, attachments: [], message: 'Invalid attachment.' };
    const { filename, content } = file as { filename?: unknown; content?: unknown };
    if (typeof filename !== 'string' || !(content instanceof Uint8Array)) {
      return { ok: false, attachments: [], message: 'Invalid attachment.' };
    }
    const safeName = path.basename(filename.replace(/[\\/\r\n\0]/g, '_')).slice(0, 255) || 'attachment';
    if (content.byteLength > maximumAttachmentSize) {
      return { ok: false, attachments: [], message: `${safeName} exceeds the 25 MB per-file limit.` };
    }
    total += content.byteLength;
    if (total > maximumTotalSize) {
      return { ok: false, attachments: [], message: 'Attachments cannot exceed 50 MB in total.' };
    }
    attachments.push({ id: randomUUID(), filename: safeName, size: content.byteLength, content: Buffer.from(content) });
  }
  for (const attachment of attachments) selectedAttachments.set(attachment.id, attachment);
  while (selectedAttachments.size > 200) {
    const oldestId = selectedAttachments.keys().next().value;
    if (oldestId) selectedAttachments.delete(oldestId);
    else break;
  }
  return { ok: true, attachments: attachments.map(({ id, filename, size }) => ({ id, filename, size })) };
}

export async function prepareDraftAttachments(
  account: StoredAccount,
  folderPath: string,
  uid: number,
): Promise<AttachmentSelectionResult> {
  if (demoModeEnabled()) {
    const body = mailCache().getMessageBody(account.id, folderPath, uid);
    const html = outgoingHtml(body?.html ?? undefined);
    if (body?.messageId?.endsWith('@draft.emzero.invalid>') && body.attachments.length) {
      const files = await retainedAgentFiles(account, folderPath, uid, body.messageId);
      return { ...addDroppedAttachments(files), html };
    }
    return { ok: true, attachments: [], html };
  }
  let password = '';
  let imap: ImapFlow | null = null;
  let lock: Awaited<ReturnType<ImapFlow['getMailboxLock']>> | null = null;
  try {
    password = await resolveMailSecret(account);
    imap = createImapClient(account, password, 30_000);
    await imap.connect();
    lock = await imap.getMailboxLock(folderPath, { readOnly: true });
    const fetched = await imap.fetchOne(uid, { source: true }, { uid: true });
    if (!fetched || !fetched.source) throw new Error('This draft is no longer available.');
    const parsed = await simpleParser(fetched.source);
    const inlineable = (attachment: Attachment) => Boolean(
      attachment.related && attachment.cid &&
      /^image\/(?:png|jpeg|gif|webp)$/i.test(attachment.contentType) &&
      attachment.size <= 5 * 1024 * 1024,
    );
    // Embedded files the editor cannot show inline are kept as attachments, never dropped.
    const sourceAttachments = parsed.attachments.filter((attachment) => !inlineable(attachment));
    const inlineImages = new Map(parsed.attachments
      .filter(inlineable)
      .map((attachment) => [attachment.cid!, `data:${attachment.contentType};base64,${attachment.content.toString('base64')}`]));
    const restoredHtml = typeof parsed.html === 'string'
      ? parsed.html.replace(/cid:([^"'\s>]+)/gi, (original, cid: string) => inlineImages.get(cid) ?? original)
      : undefined;
    if (sourceAttachments.length > maximumAttachmentCount) throw new Error('This draft has too many attachments.');
    if (sourceAttachments.some((attachment) => attachment.size > maximumAttachmentSize)) {
      throw new Error('This draft contains an attachment larger than 25 MB.');
    }
    if (sourceAttachments.reduce((total, attachment) => total + attachment.size, 0) > maximumTotalSize) {
      throw new Error('This draft contains more than 50 MB of attachments.');
    }
    const attachments = sourceAttachments.map((attachment): SelectedAttachment => ({
      id: randomUUID(),
      filename: path.basename(attachment.filename || 'attachment'),
      size: attachment.size,
      content: attachment.content,
    }));
    for (const attachment of attachments) selectedAttachments.set(attachment.id, attachment);
    while (selectedAttachments.size > 200) {
      const oldestId = selectedAttachments.keys().next().value;
      if (oldestId) selectedAttachments.delete(oldestId);
      else break;
    }
    return {
      ok: true,
      attachments: attachments.map(({ id, filename, size }) => ({ id, filename, size })),
      html: restoredHtml ? outgoingHtml(restoredHtml) : undefined,
      bcc: parsedAddresses(parsed.bcc),
    };
  } catch (error) {
    return {
      ok: false,
      attachments: [],
      message: `Could not prepare draft: ${errorMessage(error, password)}`,
    };
  } finally {
    lock?.release();
    await closeImap(imap);
  }
}

export async function resolveOutgoingAttachments(
  attachments: MailOutgoingAttachment[],
): Promise<Array<{ filename: string; content: Buffer }>> {
  if (attachments.length > maximumAttachmentCount) throw new Error('Attach no more than 20 files.');
  let total = 0;
  return Promise.all(
    attachments.map(async (attachment) => {
      const selected = selectedAttachments.get(attachment.id);
      if (
        !selected ||
        selected.filename !== attachment.filename ||
        selected.size !== attachment.size
      ) {
        throw new Error(`Select ${attachment.filename} again before sending.`);
      }
      const content = selected.content ?? (selected.path ? await readFile(selected.path) : null);
      if (!content) throw new Error(`Select ${selected.filename} again before sending.`);
      if (content.length !== selected.size || content.length > maximumAttachmentSize) {
        throw new Error(`${selected.filename} changed after it was selected.`);
      }
      total += content.length;
      if (total > maximumTotalSize) throw new Error('Attachments cannot exceed 50 MB in total.');
      return { filename: selected.filename, content };
    }),
  );
}

export function releaseOutgoingAttachments(attachments: MailOutgoingAttachment[]): void {
  for (const attachment of attachments) selectedAttachments.delete(attachment.id);
}

export async function saveMessageAttachment(
  account: StoredAccount,
  folderPath: string,
  uid: number,
  attachmentIndex: number,
): Promise<AttachmentSaveResult> {
  let password = '';
  try {
    password = await resolveMailSecret(account);
    const { filename, content } = await loadMessageAttachment(
      account,
      password,
      folderPath,
      uid,
      attachmentIndex,
    );
    const destination = await dialog.showSaveDialog({ title: 'Save attachment', defaultPath: filename });
    if (destination.canceled || !destination.filePath) return { ok: true, canceled: true };
    await writeFile(destination.filePath, content);
    const savedAttachmentId = randomUUID();
    savedAttachments.set(savedAttachmentId, destination.filePath);
    while (savedAttachments.size > 100) {
      const oldestId = savedAttachments.keys().next().value;
      if (oldestId) savedAttachments.delete(oldestId);
    }
    return { ok: true, message: `${filename} saved.`, savedAttachmentId };
  } catch (error) {
    return { ok: false, message: `Could not save attachment: ${errorMessage(error, password)}` };
  }
}

export async function openMessageAttachment(
  account: StoredAccount,
  folderPath: string,
  uid: number,
  attachmentIndex: number,
): Promise<AttachmentSaveResult> {
  let password = '';
  try {
    password = await resolveMailSecret(account);
    const { filename, content } = await loadMessageAttachment(
      account,
      password,
      folderPath,
      uid,
      attachmentIndex,
    );
    const directory = path.join(os.tmpdir(), 'emzero-attachments', randomUUID());
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporaryPath = path.join(directory, filename);
    await writeFile(temporaryPath, content, { mode: 0o600 });
    const openError = await shell.openPath(temporaryPath);
    if (openError) return { ok: false, message: `Could not open attachment: ${openError}` };
    return { ok: true, message: `${filename} opened.` };
  } catch (error) {
    return { ok: false, message: `Could not open attachment: ${errorMessage(error, password)}` };
  }
}

export function revealSavedAttachment(savedAttachmentId: string): boolean {
  const filePath = savedAttachments.get(savedAttachmentId);
  if (!filePath) return false;
  shell.showItemInFolder(filePath);
  return true;
}
