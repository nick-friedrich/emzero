import type { MailAlias } from './aliases.js';
import type { MailSignature } from './signatures.js';

export interface MailServerSettings {
  host: string;
  port: number;
  secure: boolean;
}

export interface AccountDraft {
  name: string;
  email: string;
  username: string;
  credentials:
    | { type: 'password'; password: string }
    | { type: 'microsoft-oauth' };
  imap: MailServerSettings;
  smtp: MailServerSettings;
}

export const MICROSOFT_CLIENT_ID = '60529e00-ea91-4691-9575-6a1a6c665d9c';

export interface AccountSummary {
  id: string;
  name: string;
  email: string;
  username: string;
  imap: MailServerSettings;
  smtp: MailServerSettings;
  authentication: 'password' | 'microsoft-oauth';
  createdAt: string;
  /** Identifies the account in mixed-account views such as the unified inbox. */
  color: AccountColor;
  /** Extra addresses this account can send as. */
  aliases: MailAlias[];
}

export const ACCOUNT_COLORS = [
  'blue',
  'violet',
  'pink',
  'orange',
  'emerald',
  'amber',
  'sky',
  'rose',
  'teal',
  'indigo',
] as const;

export type AccountColor = (typeof ACCOUNT_COLORS)[number];

export function isAccountColor(value: unknown): value is AccountColor {
  return typeof value === 'string' && (ACCOUNT_COLORS as readonly string[]).includes(value);
}

/**
 * Gives every account without a valid color the first palette color not yet
 * in use, oldest account first, so defaults stay distinct and stable.
 */
export function withAccountColors<T extends { createdAt: string; color?: unknown }>(
  accounts: T[],
): (T & { color: AccountColor })[] {
  const used = new Set(accounts.map(({ color }) => color).filter(isAccountColor));
  const assigned = new Map<T, AccountColor>();
  const uncolored = accounts
    .filter(({ color }) => !isAccountColor(color))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  uncolored.forEach((account, index) => {
    const color =
      ACCOUNT_COLORS.find((candidate) => !used.has(candidate)) ??
      ACCOUNT_COLORS[(accounts.length + index) % ACCOUNT_COLORS.length];
    used.add(color);
    assigned.set(account, color);
  });
  return accounts.map((account) => ({
    ...account,
    color: isAccountColor(account.color) ? account.color : assigned.get(account)!,
  }));
}

export interface MailFolderSummary {
  path: string;
  name: string;
  parentPath: string;
  delimiter: string;
  specialUse: string | null;
  selectable: boolean;
  unreadCount: number;
  totalCount?: number;
  supportsEmzeroKeywords?: boolean;
}

export function findInboxFolder(
  folders: MailFolderSummary[],
): MailFolderSummary | undefined {
  return (
    folders.find((folder) => folder.selectable && folder.specialUse === '\\Inbox') ??
    folders.find(
      (folder) =>
        folder.selectable &&
        (folder.path.toLowerCase() === 'inbox' || folder.name.toLowerCase() === 'inbox'),
    )
  );
}

export function inboxUnreadCount(folders: MailFolderSummary[]): number {
  return findInboxFolder(folders)?.unreadCount ?? 0;
}

export function findArchiveFolder(
  folders: MailFolderSummary[],
): MailFolderSummary | undefined {
  return folders.find(
    (folder) => folder.selectable && folder.specialUse === '\\Archive',
  );
}

export function displayFolderName(folder: MailFolderSummary): string {
  if (
    folder.specialUse === '\\Inbox' ||
    folder.name.toLowerCase() === 'inbox' ||
    folder.path.toLowerCase() === 'inbox'
  ) {
    return 'Inbox';
  }
  return folder.name;
}

export function accountUnreadCount(folders: MailFolderSummary[]): number {
  return folders.reduce(
    (total, folder) =>
      total +
      (folder.selectable && folder.specialUse !== '\\Trash' ? folder.unreadCount : 0),
    0,
  );
}

export interface FolderListResult {
  ok: boolean;
  folders: MailFolderSummary[];
  source?: 'server' | 'cache';
  message?: string;
}

export type FolderMutationResult = FolderListResult;

export interface FolderCreateRequest {
  name: string;
  parentPath: string;
}

export interface FolderRenameRequest {
  folderPath: string;
  name: string;
}

export interface FolderMoveRequest {
  folderPath: string;
  parentPath: string;
  beforePath: string | null;
}

export type FolderDropMode = 'before' | 'inside' | 'after' | 'root';

export function folderMoveRequestForDrop(
  folders: MailFolderSummary[],
  sourcePath: string,
  targetPath: string | null,
  mode: FolderDropMode,
): FolderMoveRequest | null {
  const source = folders.find((folder) => folder.path === sourcePath);
  if (!source || !manageableFolder(source)) return null;
  if (mode === 'root') {
    return { folderPath: source.path, parentPath: '', beforePath: null };
  }
  const target = targetPath
    ? folders.find((folder) => folder.path === targetPath)
    : undefined;
  if (
    !target ||
    target.path === source.path ||
    target.path.startsWith(`${source.path}${source.delimiter}`)
  ) return null;
  if (mode === 'inside') {
    return { folderPath: source.path, parentPath: target.path, beforePath: null };
  }
  if (mode === 'before') {
    return {
      folderPath: source.path,
      parentPath: target.parentPath,
      beforePath: target.path,
    };
  }
  const siblings = folders.filter(
    (folder) => folder.parentPath === target.parentPath && folder.path !== source.path,
  );
  const targetIndex = siblings.findIndex((folder) => folder.path === target.path);
  return {
    folderPath: source.path,
    parentPath: target.parentPath,
    beforePath: siblings[targetIndex + 1]?.path ?? null,
  };
}

export function optimisticFolderMove(
  folders: MailFolderSummary[],
  request: FolderMoveRequest,
): MailFolderSummary[] | null {
  const source = folders.find((folder) => folder.path === request.folderPath);
  if (!source) return null;
  const nextPath = request.parentPath
    ? `${request.parentPath}${source.delimiter}${source.name}`
    : source.name;
  const descendantPrefix = `${source.path}${source.delimiter}`;
  const movedPaths = new Set(
    folders
      .filter(
        (folder) => folder.path === source.path || folder.path.startsWith(descendantPrefix),
      )
      .map((folder) => folder.path),
  );
  const updated = folders.map((folder) => {
    if (!movedPaths.has(folder.path)) return folder;
    if (folder.path === source.path) {
      return { ...folder, path: nextPath, parentPath: request.parentPath };
    }
    return {
      ...folder,
      path: `${nextPath}${folder.path.slice(source.path.length)}`,
      parentPath: `${nextPath}${folder.parentPath.slice(source.path.length)}`,
    };
  });
  const moved = updated.filter((_, index) => movedPaths.has(folders[index].path));
  const remaining = updated.filter((_, index) => !movedPaths.has(folders[index].path));
  if (request.beforePath) {
    const beforeIndex = remaining.findIndex((folder) => folder.path === request.beforePath);
    if (beforeIndex < 0) return null;
    remaining.splice(beforeIndex, 0, ...moved);
  } else {
    remaining.push(...moved);
  }
  return remaining;
}

export function manageableFolder(folder: MailFolderSummary): boolean {
  return folder.specialUse === null;
}

export function orderedFolderTree(folders: MailFolderSummary[]): MailFolderSummary[] {
  const paths = new Set(folders.map((folder) => folder.path));
  const children = new Map<string, MailFolderSummary[]>();
  for (const folder of folders) {
    const parentPath = paths.has(folder.parentPath) ? folder.parentPath : '';
    const siblings = children.get(parentPath) ?? [];
    siblings.push(folder);
    children.set(parentPath, siblings);
  }
  const ordered: MailFolderSummary[] = [];
  const visit = (parentPath: string) => {
    for (const folder of children.get(parentPath) ?? []) {
      ordered.push(folder);
      visit(folder.path);
    }
  };
  visit('');
  return ordered;
}

export function visibleFolderTree(
  folders: MailFolderSummary[],
  collapsedPaths: ReadonlySet<string>,
): MailFolderSummary[] {
  const byPath = new Map(folders.map((folder) => [folder.path, folder]));
  return orderedFolderTree(folders).filter((folder) => {
    let parentPath = folder.parentPath;
    while (parentPath) {
      if (collapsedPaths.has(parentPath)) return false;
      parentPath = byPath.get(parentPath)?.parentPath ?? '';
    }
    return true;
  });
}

export interface MailAddressSummary {
  name: string | null;
  address: string | null;
  /** Locally cached image data. Remote message-provided URLs are never exposed here. */
  avatarUrl?: string | null;
}

export interface MailMessageSummary {
  folderPath: string;
  uid: number;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  subject: string;
  from: MailAddressSummary[];
  to: MailAddressSummary[];
  sentAt: string | null;
  receivedAt: string | null;
  unread: boolean;
  flagged: boolean;
  important: boolean;
  dueDate: string | null;
  color: import('./message-keywords.js').EmzeroMessageColor | null;
  size: number | null;
  /** Short plain-text excerpt of a locally cached body; absent before body download. */
  preview?: string;
  /** Local AI classification; present only while smart inboxes are enabled. */
  insights?: import('./mail-insights.js').MessageInsights;
}

export interface MessageListResult {
  ok: boolean;
  messages: MailMessageSummary[];
  total: number;
  source?: 'server' | 'cache';
  syncedAt?: string | null;
  supportsEmzeroKeywords?: boolean;
  message?: string;
}

export interface MailSearchRequest {
  query: string;
  accountId?: string;
  folderPath?: string;
  /** Limits results to folders with this IMAP special-use flag, such as `\\Trash`. */
  specialUse?: string;
  limit?: number;
  sort?: 'relevance' | 'newest' | 'oldest';
}

export interface MailSearchItem {
  accountId: string;
  folder: MailFolderSummary;
  message: MailMessageSummary;
  snippet: string | null;
}

export interface MailSearchResult {
  ok: boolean;
  items: MailSearchItem[];
  message?: string;
}

export type BulkMessageAction = 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'move' | 'delete';

export interface BulkMessageGroup {
  accountId: string;
  folderPath: string;
  uids: number[];
  destinationAccountId?: string;
  destinationPath?: string;
}

export interface MessageMoveDestination {
  accountId: string;
  folderPath: string;
}

export interface BulkMessageJobRequest {
  action: BulkMessageAction;
  groups: BulkMessageGroup[];
}

export interface BulkMessageJobStartResult {
  ok: boolean;
  jobId?: string;
  message?: string;
}

export interface BulkMessageJobProgress {
  jobId: string;
  action: BulkMessageAction;
  state: 'running' | 'stopping' | 'completed' | 'stopped' | 'error';
  total: number;
  processed: number;
  accountId?: string;
  folderPath?: string;
  processedUids?: number[];
  folder?: MailFolderSummary;
  message?: string;
}

export function chunkMessageUids(uids: number[], chunkSize: number): number[][] {
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new RangeError('Chunk size must be a positive integer.');
  }
  const chunks: number[][] = [];
  for (let offset = 0; offset < uids.length; offset += chunkSize) {
    chunks.push(uids.slice(offset, offset + chunkSize));
  }
  return chunks;
}

export interface MailAttachmentSummary {
  filename: string;
  contentType: string;
  size: number;
  related: boolean;
}

export interface MailOutgoingAttachment {
  id: string;
  filename: string;
  size: number;
}

export interface AttachmentSelectionResult {
  ok: boolean;
  attachments: MailOutgoingAttachment[];
  message?: string;
  html?: string;
  /** Set when restoring a saved draft: its blind-copied recipients. */
  bcc?: MailAddressSummary[];
}

export interface AttachmentSaveResult extends MessageOperationResult {
  canceled?: boolean;
  savedAttachmentId?: string;
}

export interface PdfExportRequest {
  title: string;
  html: string;
}

export interface PdfExportResult extends MessageOperationResult {
  canceled?: boolean;
}

export interface MailMessageDetail {
  uid: number;
  messageId: string | null;
  subject: string;
  from: MailAddressSummary[];
  to: MailAddressSummary[];
  cc: MailAddressSummary[];
  replyTo: MailAddressSummary[];
  sentAt: string | null;
  text: string;
  html: string | null;
  htmlHasQuotedText: boolean;
  attachments: MailAttachmentSummary[];
}

export interface MessageDetailResult {
  ok: boolean;
  messageDetail?: MailMessageDetail;
  source?: 'server' | 'cache';
  message?: string;
}

export interface MessageOperationResult {
  ok: boolean;
  message?: string;
}

export interface MailSendDraft {
  to: MailAddressSummary[];
  cc: MailAddressSummary[];
  bcc: MailAddressSummary[];
  subject: string;
  text: string;
  html?: string;
  inReplyTo: string | null;
  references: string[];
  attachments: MailOutgoingAttachment[];
  /** Send as this alias address; omitted sends from the account's own address. */
  from?: string;
}

export type MailReplyDraft = MailSendDraft;

export interface MailSendResult extends MessageOperationResult {
  messageId?: string;
  savedToSent?: boolean;
  sentMessage?: MailMessageSummary;
}

export type MailSendKind = 'reply' | 'message';

/** Accepted for background delivery; the outcome arrives as a {@link MailSendJob} update. */
export interface MailSendQueueResult extends MessageOperationResult {
  jobId?: string;
}

export interface MailSendJob {
  jobId: string;
  accountId: string;
  kind: MailSendKind;
  subject: string;
  state: 'sending' | 'sent' | 'failed';
  message?: string;
  sentMessage?: MailMessageSummary;
}

export interface MailDraftReference {
  folderPath: string;
  uid: number;
}

export interface MailDraftSaveResult extends MessageOperationResult {
  draft?: MailDraftReference;
}

export type MailComposerKind = 'new' | 'reply' | 'draft';

export type MailWindowContext =
  | {
      kind: 'composer';
      composerKind: MailComposerKind;
      accountId: string;
      draft: MailSendDraft;
      draftReference?: MailDraftReference;
      /** The popping-out composer's draft session, so this window replaces its saved copy. */
      draftSessionKey?: string;
      /** The draft has edits the saved copy lacks, so the window saves it soon after opening. */
      draftUnsaved?: boolean;
    }
  | {
      kind: 'message';
      accountId: string;
      folderPath: string;
      uid: number;
    };

export interface RecipientSuggestion extends MailAddressSummary {
  address: string;
}

export interface AccountOperationResult {
  ok: boolean;
  message: string;
  account?: AccountSummary;
}

export interface AccountReorderResult {
  ok: boolean;
  message: string;
  accounts?: AccountSummary[];
}

export interface AccountBackupExportRequest {
  password: string;
  includeCredentials: boolean;
  includeAppSettings: boolean;
  appSettings?: AppSettingsBackup;
}

export type BackupSignature = MailSignature;

export interface AppSettingsBackup {
  theme: string;
  interfaceFont: string;
  alwaysLoadRemoteImages: boolean;
  markReadOnOpen: boolean;
  selectNextOnDelete: boolean;
  desktopNotifications: boolean;
  signatures: BackupSignature[];
}

export interface AccountBackupImportRequest {
  selectionId: string;
  password: string;
}

export interface AccountBackupSelectionResult {
  ok: boolean;
  message: string;
  selectionId?: string;
  fileName?: string;
  canceled?: boolean;
}

export interface AccountBackupResult {
  ok: boolean;
  message: string;
  accounts?: AccountSummary[];
  canceled?: boolean;
  appSettings?: AppSettingsBackup;
}

export interface AccountUpdate {
  name?: string;
  color?: AccountColor;
  aliases?: MailAlias[];
}

/** Changed sign-in and server details for an existing account; verified before saving. */
export interface AccountConnectionUpdate {
  username: string;
  imap: MailServerSettings;
  smtp: MailServerSettings;
  /** A new password; omit or leave empty to keep the stored one. */
  password?: string;
}

export interface MicrosoftAuthStartResult {
  ok: boolean;
  message: string;
  sessionId?: string;
  userCode?: string;
  verificationUri?: string;
  expiresAt?: string;
}

export interface MailSyncStatus {
  state: 'idle' | 'syncing' | 'error';
  lastSyncedAt: string | null;
  message?: string;
}

export interface MailProvider {
  id: string;
  name: string;
  domains: string[];
  mxPatterns: string[];
  imap: MailServerSettings;
  smtp: MailServerSettings;
  authentication?: 'password' | 'microsoft-oauth';
  documentationUrl: string;
}

export interface ProviderDiscoveryResult {
  provider: MailProvider | null;
  detectedBy: 'domain' | 'mx' | null;
}

export const ACCOUNT_CHANNELS = {
  list: 'accounts:list',
  test: 'accounts:test',
  save: 'accounts:save',
  beginMicrosoftAuth: 'accounts:microsoft-auth-begin',
  openMicrosoftAuthPage: 'accounts:microsoft-auth-open-page',
  finishMicrosoftAuth: 'accounts:microsoft-auth-finish',
  cancelMicrosoftAuth: 'accounts:microsoft-auth-cancel',
  openGmailAppPasswordHelp: 'accounts:gmail-app-password-help',
  openExternalLink: 'app:open-external-link',
  readerBack: 'window:reader-back',
  openMailWindow: 'window:open-mail',
  openSettingsWindow: 'window:open-settings',
  getMailWindowContext: 'window:get-mail-context',
  update: 'accounts:update',
  updateConnection: 'accounts:update-connection',
  reorder: 'accounts:reorder',
  remove: 'accounts:remove',
  exportBackup: 'accounts:backup-export',
  selectBackup: 'accounts:backup-select',
  importBackup: 'accounts:backup-import',
  providers: 'providers:list',
  discoverProvider: 'providers:discover',
  listFolders: 'folders:list',
  createFolder: 'folders:create',
  renameFolder: 'folders:rename',
  moveFolder: 'folders:move',
  deleteFolder: 'folders:delete',
  listMessages: 'messages:list',
  searchMessages: 'messages:search',
  searchServerMessages: 'messages:search-server',
  getMessage: 'messages:get',
  prefetchMessage: 'messages:prefetch',
  setMessageUnread: 'messages:set-unread',
  setMessageFlagged: 'messages:set-flagged',
  setMessageImportant: 'messages:set-important',
  setMessageColor: 'messages:set-color',
  deleteMessages: 'messages:delete',
  moveMessages: 'messages:move',
  startBulkMessageJob: 'messages:bulk-start',
  cancelBulkMessageJob: 'messages:bulk-cancel',
  bulkMessageJobChanged: 'messages:bulk-changed',
  sendReply: 'messages:send-reply',
  sendMessage: 'messages:send',
  retrySend: 'messages:send-retry',
  dismissSend: 'messages:send-dismiss',
  sendJobChanged: 'messages:send-changed',
  suggestRecipients: 'messages:suggest-recipients',
  selectAttachments: 'attachments:select',
  addDroppedAttachments: 'attachments:add-dropped',
  prepareDraftAttachments: 'attachments:prepare-draft',
  openAttachment: 'attachments:open',
  saveAttachment: 'attachments:save',
  revealSavedAttachment: 'attachments:reveal-saved',
  exportPdf: 'messages:export-pdf',
  saveDraft: 'drafts:save',
  deleteDraft: 'drafts:delete',
  syncStatus: 'sync:status',
  syncNow: 'sync:now',
  syncChanged: 'sync:changed',
  syncMailboxChanged: 'sync:mailbox-changed',
  setNotificationsEnabled: 'notifications:set-enabled',
  demoModeEnabled: 'demo:enabled',
  setDemoModeEnabled: 'demo:set-enabled',
} as const;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function defaultAccountName(email: string): string {
  return email.trim();
}

const IMPLICIT_TLS_PORTS = new Set([465, 993]);
const STARTTLS_PORTS = new Set([25, 143, 587]);

/**
 * Whether to open the connection with implicit TLS. Well-known ports only work one way,
 * so they override the checkbox: implicit TLS on 587 fails with WRONG_VERSION_NUMBER.
 */
export function usesImplicitTls(server: MailServerSettings): boolean {
  if (IMPLICIT_TLS_PORTS.has(server.port)) return true;
  if (STARTTLS_PORTS.has(server.port)) return false;
  return server.secure;
}

export function validateAccountDraft(value: AccountDraft): string | null {
  if (!value.name.trim()) return 'Enter a name for this account.';
  if (!emailPattern.test(value.email.trim())) return 'Enter a valid email address.';
  if (!value.username.trim()) return 'Enter the username used by your mail provider.';
  if (!value.credentials || typeof value.credentials !== 'object') {
    return 'Choose how to authenticate this account.';
  }
  if (value.credentials.type === 'password' && !value.credentials.password) {
    return 'Enter your password or app password.';
  }
  for (const [label, server] of [
    ['IMAP', value.imap],
    ['SMTP', value.smtp],
  ] as const) {
    if (!server.host.trim()) return `Enter the ${label} server hostname.`;
    if (!Number.isInteger(server.port) || server.port < 1 || server.port > 65_535) {
      return `Enter a valid ${label} port.`;
    }
  }

  return null;
}
