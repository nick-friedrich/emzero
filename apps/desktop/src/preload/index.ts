import { AGENT_CHANNELS, type AgentApi } from '../shared/agents.js';
import { contextBridge, ipcRenderer } from 'electron';
import {
  AI_CHANNELS,
  type AiDraftMessageRequest,
  type AiDraftMessageProgress,
  type AiDraftMessageResult,
  type AiModelListRequest,
  type AiModelListResult,
  type AiOperationResult,
  type AiSettingsSummary,
  type AiSettingsUpdate,
} from '../shared/ai.js';
import {
  ACCOUNT_CHANNELS,
  type AccountDraft,
  type AccountBackupExportRequest,
  type AccountBackupImportRequest,
  type AccountBackupResult,
  type AccountBackupSelectionResult,
  type AccountOperationResult,
  type AccountReorderResult,
  type AccountConnectionUpdate,
  type AccountUpdate,
  type AccountSummary,
  type PdfExportRequest,
  type PdfExportResult,
  type BulkMessageJobProgress,
  type BulkMessageJobRequest,
  type BulkMessageJobStartResult,
  type FolderListResult,
  type FolderCreateRequest,
  type FolderMoveRequest,
  type FolderMutationResult,
  type FolderRenameRequest,
  type MessageListResult,
  type MessageDetailResult,
  type MessageOperationResult,
  type MailProvider,
  type MailReplyDraft,
  type MailSearchRequest,
  type MailSearchResult,
  type MailSendDraft,
  type MailSendJob,
  type MailSendQueueResult,
  type MailSyncStatus,
  type MicrosoftAuthStartResult,
  type MailDraftReference,
  type MailDraftSaveResult,
  type MailWindowContext,
  type ProviderDiscoveryResult,
  type RecipientSuggestion,
  type AttachmentSaveResult,
  type AttachmentSelectionResult,
} from '../shared/accounts.js';
import type { EmzeroMessageColor } from '../shared/message-keywords.js';
import {
  SIGNATURE_CHANNELS,
  type MailSignature,
  type SignatureListResult,
} from '../shared/signatures.js';
import {
  SMART_INBOX_CHANNELS,
  type MailInsightsStatus,
  type SmartInboxDraft,
  type SmartInboxOperationResult,
  type SmartInboxSettings,
} from '../shared/mail-insights.js';

export interface EmzeroDesktopApi {
  platform: NodeJS.Platform;
  onReaderBack: (listener: () => void) => () => void;
  openExternalLink: (url: string) => Promise<boolean>;
  openMailWindow: (context: MailWindowContext) => Promise<boolean>;
  openSettingsWindow: () => Promise<boolean>;
  getMailWindowContext: (windowId: string) => Promise<MailWindowContext | null>;
  agents: AgentApi;
  ai: {
    getSettings: () => Promise<AiSettingsSummary>;
    saveSettings: (settings: AiSettingsUpdate) => Promise<AiOperationResult>;
    removeSettings: () => Promise<AiOperationResult>;
    listModels: (request: AiModelListRequest) => Promise<AiModelListResult>;
    draftMessage: (
      request: AiDraftMessageRequest,
      onProgress?: (text: string) => void,
    ) => Promise<AiDraftMessageResult>;
  };
  accounts: {
    list: () => Promise<AccountSummary[]>;
    test: (draft: AccountDraft) => Promise<AccountOperationResult>;
    save: (draft: AccountDraft) => Promise<AccountOperationResult>;
    beginMicrosoftAuth: () => Promise<MicrosoftAuthStartResult>;
    openMicrosoftAuthPage: (verificationUri: string) => Promise<boolean>;
    finishMicrosoftAuth: (
      sessionId: string,
      draft: AccountDraft,
    ) => Promise<AccountOperationResult>;
    cancelMicrosoftAuth: (sessionId: string) => Promise<boolean>;
    openGmailAppPasswordHelp: () => Promise<void>;
    update: (accountId: string, update: AccountUpdate) => Promise<AccountOperationResult>;
    updateConnection: (
      accountId: string,
      update: AccountConnectionUpdate,
    ) => Promise<AccountOperationResult>;
    reorder: (accountIds: string[]) => Promise<AccountReorderResult>;
    remove: (accountId: string) => Promise<AccountOperationResult>;
    exportBackup: (request: AccountBackupExportRequest) => Promise<AccountBackupResult>;
    selectBackup: () => Promise<AccountBackupSelectionResult>;
    importBackup: (request: AccountBackupImportRequest) => Promise<AccountBackupResult>;
  };
  signatures: {
    list: () => Promise<SignatureListResult>;
    save: (signatures: MailSignature[]) => Promise<boolean>;
  };
  folders: {
    list: (accountId: string, refresh?: boolean) => Promise<FolderListResult>;
    create: (accountId: string, request: FolderCreateRequest) => Promise<FolderMutationResult>;
    rename: (accountId: string, request: FolderRenameRequest) => Promise<FolderMutationResult>;
    move: (accountId: string, request: FolderMoveRequest) => Promise<FolderMutationResult>;
    delete: (accountId: string, folderPath: string) => Promise<FolderMutationResult>;
  };
  messages: {
    list: (accountId: string, folderPath: string, refresh?: boolean) => Promise<MessageListResult>;
    search: (request: MailSearchRequest) => Promise<MailSearchResult>;
    searchServer: (request: MailSearchRequest) => Promise<MailSearchResult>;
    get: (accountId: string, folderPath: string, uid: number) => Promise<MessageDetailResult>;
    prefetch: (accountId: string, folderPath: string, uid: number) => Promise<MessageDetailResult>;
    setUnread: (
      accountId: string,
      folderPath: string,
      uids: number[],
      unread: boolean,
    ) => Promise<MessageOperationResult>;
    setFlagged: (
      accountId: string,
      folderPath: string,
      uids: number[],
      flagged: boolean,
    ) => Promise<MessageOperationResult>;
    setImportant: (
      accountId: string,
      folderPath: string,
      uids: number[],
      important: boolean,
      dueDate?: string,
    ) => Promise<MessageOperationResult>;
    setColor: (
      accountId: string,
      folderPath: string,
      uids: number[],
      color: EmzeroMessageColor | null,
    ) => Promise<MessageOperationResult>;
    delete: (
      accountId: string,
      folderPath: string,
      uids: number[],
    ) => Promise<MessageOperationResult>;
    move: (
      accountId: string,
      folderPath: string,
      uids: number[],
      destinationAccountId: string,
      destinationPath: string,
    ) => Promise<MessageOperationResult>;
    startBulkJob: (request: BulkMessageJobRequest) => Promise<BulkMessageJobStartResult>;
    cancelBulkJob: (jobId: string) => Promise<boolean>;
    onBulkJobProgress: (listener: (progress: BulkMessageJobProgress) => void) => () => void;
    /** Queues a reply for background delivery; the outcome arrives through `onSendJob`. */
    sendReply: (
      accountId: string,
      draft: MailReplyDraft,
      draftReference?: MailDraftReference,
      draftKey?: string,
    ) => Promise<MailSendQueueResult>;
    /** Queues a message for background delivery; the outcome arrives through `onSendJob`. */
    send: (
      accountId: string,
      draft: MailSendDraft,
      draftReference?: MailDraftReference,
      draftKey?: string,
    ) => Promise<MailSendQueueResult>;
    retrySend: (jobId: string) => Promise<MailSendQueueResult>;
    dismissSend: (jobId: string) => Promise<void>;
    onSendJob: (listener: (job: MailSendJob) => void) => () => void;
    suggestRecipients: (accountId: string, query: string) => Promise<RecipientSuggestion[]>;
    selectAttachments: () => Promise<AttachmentSelectionResult>;
    addDroppedAttachments: (files: { filename: string; content: Uint8Array }[]) => Promise<AttachmentSelectionResult>;
    prepareDraftAttachments: (
      accountId: string,
      folderPath: string,
      uid: number,
    ) => Promise<AttachmentSelectionResult>;
    openAttachment: (
      accountId: string,
      folderPath: string,
      uid: number,
      attachmentIndex: number,
    ) => Promise<AttachmentSaveResult>;
    saveAttachment: (
      accountId: string,
      folderPath: string,
      uid: number,
      attachmentIndex: number,
    ) => Promise<AttachmentSaveResult>;
    revealSavedAttachment: (savedAttachmentId: string) => Promise<boolean>;
    exportPdf: (request: PdfExportRequest) => Promise<PdfExportResult>;
    /** `sessionKey` ties saves to one composer so a pop-out window can take its draft over. */
    saveDraft: (
      accountId: string,
      draft: MailSendDraft,
      previous?: MailDraftReference,
      sessionKey?: string,
    ) => Promise<MailDraftSaveResult>;
    deleteDraft: (
      accountId: string,
      draft: MailDraftReference,
      sessionKey?: string,
    ) => Promise<MessageOperationResult>;
  };
  sync: {
    status: () => Promise<MailSyncStatus>;
    now: () => Promise<MailSyncStatus>;
    onStatus: (listener: (status: MailSyncStatus) => void) => () => void;
    onMailboxChanged: (listener: () => void) => () => void;
  };
  smartInboxes: {
    getSettings: () => Promise<SmartInboxSettings>;
    status: () => Promise<MailInsightsStatus>;
    unreadCounts: () => Promise<Record<string, number>>;
    setEnabled: (enabled: boolean) => Promise<SmartInboxOperationResult>;
    create: (draft: SmartInboxDraft) => Promise<SmartInboxOperationResult>;
    update: (inboxId: string, draft: SmartInboxDraft) => Promise<SmartInboxOperationResult>;
    remove: (inboxId: string) => Promise<SmartInboxOperationResult>;
    excludeSender: (inboxId: string, address: string) => Promise<SmartInboxOperationResult>;
    onChanged: (listener: () => void) => () => void;
  };
  notifications: {
    setEnabled: (enabled: boolean) => Promise<boolean>;
  };
  demo: {
    /** Whether this session runs on the separate sample-mailbox profile. */
    enabled: () => Promise<boolean>;
    /** Restarts Emzero into or out of demo mode. */
    setEnabled: (enabled: boolean) => Promise<void>;
  };
  providers: {
    list: () => Promise<MailProvider[]>;
    discover: (email: string) => Promise<ProviderDiscoveryResult>;
  };
}

contextBridge.exposeInMainWorld('emzero', {
  platform: process.platform,
  onReaderBack: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(ACCOUNT_CHANNELS.readerBack, handler);
    return () => { ipcRenderer.removeListener(ACCOUNT_CHANNELS.readerBack, handler); };
  },
  openExternalLink: (url) => ipcRenderer.invoke(ACCOUNT_CHANNELS.openExternalLink, url),
  openMailWindow: (context) => ipcRenderer.invoke(ACCOUNT_CHANNELS.openMailWindow, context),
  openSettingsWindow: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.openSettingsWindow),
  getMailWindowContext: (windowId) =>
    ipcRenderer.invoke(ACCOUNT_CHANNELS.getMailWindowContext, windowId),
  agents: {
    list: () => ipcRenderer.invoke(AGENT_CHANNELS.list),
    create: (request) => ipcRenderer.invoke(AGENT_CHANNELS.create, request),
    setAttachments: (id, enabled) => ipcRenderer.invoke(AGENT_CHANNELS.attachments, { id, enabled }),
    revoke: (id) => ipcRenderer.invoke(AGENT_CHANNELS.revoke, id),
  },
  ai: {
    getSettings: () => ipcRenderer.invoke(AI_CHANNELS.getSettings),
    saveSettings: (settings) => ipcRenderer.invoke(AI_CHANNELS.saveSettings, settings),
    removeSettings: () => ipcRenderer.invoke(AI_CHANNELS.removeSettings),
    listModels: (request) => ipcRenderer.invoke(AI_CHANNELS.listModels, request),
    draftMessage: async (request, onProgress) => {
      const requestId = crypto.randomUUID();
      const handler = (_event: Electron.IpcRendererEvent, progress: AiDraftMessageProgress) => {
        if (
          progress &&
          progress.requestId === requestId &&
          typeof progress.text === 'string'
        ) {
          onProgress?.(progress.text);
        }
      };
      ipcRenderer.on(AI_CHANNELS.draftMessageProgress, handler);
      try {
        return await ipcRenderer.invoke(AI_CHANNELS.draftMessage, requestId, request);
      } finally {
        ipcRenderer.removeListener(AI_CHANNELS.draftMessageProgress, handler);
      }
    },
  },
  accounts: {
    list: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.list),
    test: (draft) => ipcRenderer.invoke(ACCOUNT_CHANNELS.test, draft),
    save: (draft) => ipcRenderer.invoke(ACCOUNT_CHANNELS.save, draft),
    beginMicrosoftAuth: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.beginMicrosoftAuth),
    openMicrosoftAuthPage: (verificationUri) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.openMicrosoftAuthPage, verificationUri),
    finishMicrosoftAuth: (sessionId, draft) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.finishMicrosoftAuth, sessionId, draft),
    cancelMicrosoftAuth: (sessionId) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.cancelMicrosoftAuth, sessionId),
    openGmailAppPasswordHelp: () =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.openGmailAppPasswordHelp),
    update: (accountId, update) => ipcRenderer.invoke(ACCOUNT_CHANNELS.update, accountId, update),
    updateConnection: (accountId, update) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.updateConnection, accountId, update),
    reorder: (accountIds) => ipcRenderer.invoke(ACCOUNT_CHANNELS.reorder, accountIds),
    remove: (accountId) => ipcRenderer.invoke(ACCOUNT_CHANNELS.remove, accountId),
    exportBackup: (request) => ipcRenderer.invoke(ACCOUNT_CHANNELS.exportBackup, request),
    selectBackup: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.selectBackup),
    importBackup: (request) => ipcRenderer.invoke(ACCOUNT_CHANNELS.importBackup, request),
  },
  signatures: {
    list: () => ipcRenderer.invoke(SIGNATURE_CHANNELS.list),
    save: (signatures) => ipcRenderer.invoke(SIGNATURE_CHANNELS.save, signatures),
  },
  folders: {
    list: (accountId, refresh = false) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.listFolders, accountId, refresh),
    create: (accountId, request) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.createFolder, accountId, request),
    rename: (accountId, request) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.renameFolder, accountId, request),
    move: (accountId, request) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.moveFolder, accountId, request),
    delete: (accountId, folderPath) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.deleteFolder, accountId, folderPath),
  },
  messages: {
    list: (accountId, folderPath, refresh = false) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.listMessages, accountId, folderPath, refresh),
    search: (request) => ipcRenderer.invoke(ACCOUNT_CHANNELS.searchMessages, request),
    searchServer: (request) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.searchServerMessages, request),
    get: (accountId, folderPath, uid) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.getMessage, accountId, folderPath, uid),
    prefetch: (accountId, folderPath, uid) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.prefetchMessage, accountId, folderPath, uid),
    setUnread: (accountId, folderPath, uids, unread) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.setMessageUnread, accountId, folderPath, uids, unread),
    setFlagged: (accountId, folderPath, uids, flagged) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.setMessageFlagged, accountId, folderPath, uids, flagged),
    setImportant: (accountId, folderPath, uids, important, dueDate) =>
      ipcRenderer.invoke(
        ACCOUNT_CHANNELS.setMessageImportant,
        accountId,
        folderPath,
        uids,
        important,
        dueDate,
      ),
    setColor: (accountId, folderPath, uids, color) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.setMessageColor, accountId, folderPath, uids, color),
    delete: (accountId, folderPath, uids) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.deleteMessages, accountId, folderPath, uids),
    move: (accountId, folderPath, uids, destinationAccountId, destinationPath) =>
      ipcRenderer.invoke(
        ACCOUNT_CHANNELS.moveMessages,
        accountId,
        folderPath,
        uids,
        destinationAccountId,
        destinationPath,
      ),
    startBulkJob: (request) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.startBulkMessageJob, request),
    cancelBulkJob: (jobId) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.cancelBulkMessageJob, jobId),
    onBulkJobProgress: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: BulkMessageJobProgress) =>
        listener(progress);
      ipcRenderer.on(ACCOUNT_CHANNELS.bulkMessageJobChanged, handler);
      return () => ipcRenderer.removeListener(ACCOUNT_CHANNELS.bulkMessageJobChanged, handler);
    },
    sendReply: (accountId, draft, draftReference, draftKey) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.sendReply, accountId, draft, draftReference, draftKey),
    send: (accountId, draft, draftReference, draftKey) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.sendMessage, accountId, draft, draftReference, draftKey),
    retrySend: (jobId) => ipcRenderer.invoke(ACCOUNT_CHANNELS.retrySend, jobId),
    dismissSend: (jobId) => ipcRenderer.invoke(ACCOUNT_CHANNELS.dismissSend, jobId),
    onSendJob: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, job: MailSendJob) => listener(job);
      ipcRenderer.on(ACCOUNT_CHANNELS.sendJobChanged, handler);
      return () => ipcRenderer.removeListener(ACCOUNT_CHANNELS.sendJobChanged, handler);
    },
    suggestRecipients: (accountId, query) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.suggestRecipients, accountId, query),
    selectAttachments: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.selectAttachments),
    addDroppedAttachments: (files: { filename: string; content: Uint8Array }[]) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.addDroppedAttachments, files),
    prepareDraftAttachments: (accountId, folderPath, uid) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.prepareDraftAttachments, accountId, folderPath, uid),
    openAttachment: (accountId, folderPath, uid, attachmentIndex) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.openAttachment, accountId, folderPath, uid, attachmentIndex),
    saveAttachment: (accountId, folderPath, uid, attachmentIndex) =>
      ipcRenderer.invoke(
        ACCOUNT_CHANNELS.saveAttachment,
        accountId,
        folderPath,
        uid,
        attachmentIndex,
      ),
    revealSavedAttachment: (savedAttachmentId) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.revealSavedAttachment, savedAttachmentId),
    exportPdf: (request) => ipcRenderer.invoke(ACCOUNT_CHANNELS.exportPdf, request),
    saveDraft: (accountId, draft, previous, sessionKey) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.saveDraft, accountId, draft, previous, sessionKey),
    deleteDraft: (accountId, draft, sessionKey) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.deleteDraft, accountId, draft, sessionKey),
  },
  sync: {
    status: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.syncStatus),
    now: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.syncNow),
    onStatus: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, status: MailSyncStatus) => listener(status);
      ipcRenderer.on(ACCOUNT_CHANNELS.syncChanged, handler);
      return () => ipcRenderer.removeListener(ACCOUNT_CHANNELS.syncChanged, handler);
    },
    onMailboxChanged: (listener) => {
      const handler = () => listener();
      ipcRenderer.on(ACCOUNT_CHANNELS.syncMailboxChanged, handler);
      return () => ipcRenderer.removeListener(ACCOUNT_CHANNELS.syncMailboxChanged, handler);
    },
  },
  smartInboxes: {
    getSettings: () => ipcRenderer.invoke(SMART_INBOX_CHANNELS.getSettings),
    status: () => ipcRenderer.invoke(SMART_INBOX_CHANNELS.status),
    unreadCounts: () => ipcRenderer.invoke(SMART_INBOX_CHANNELS.unreadCounts),
    setEnabled: (enabled) => ipcRenderer.invoke(SMART_INBOX_CHANNELS.setEnabled, enabled),
    create: (draft) => ipcRenderer.invoke(SMART_INBOX_CHANNELS.create, draft),
    update: (inboxId, draft) => ipcRenderer.invoke(SMART_INBOX_CHANNELS.update, inboxId, draft),
    remove: (inboxId) => ipcRenderer.invoke(SMART_INBOX_CHANNELS.remove, inboxId),
    excludeSender: (inboxId, address) =>
      ipcRenderer.invoke(SMART_INBOX_CHANNELS.excludeSender, inboxId, address),
    onChanged: (listener) => {
      const handler = () => listener();
      ipcRenderer.on(SMART_INBOX_CHANNELS.changed, handler);
      return () => ipcRenderer.removeListener(SMART_INBOX_CHANNELS.changed, handler);
    },
  },
  notifications: {
    setEnabled: (enabled) =>
      ipcRenderer.invoke(ACCOUNT_CHANNELS.setNotificationsEnabled, enabled),
  },
  demo: {
    enabled: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.demoModeEnabled),
    setEnabled: (enabled) => ipcRenderer.invoke(ACCOUNT_CHANNELS.setDemoModeEnabled, enabled),
  },
  providers: {
    list: () => ipcRenderer.invoke(ACCOUNT_CHANNELS.providers),
    discover: (email) => ipcRenderer.invoke(ACCOUNT_CHANNELS.discoverProvider, email),
  },
} satisfies EmzeroDesktopApi);
