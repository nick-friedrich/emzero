import { MessageHtmlFrame } from './message-html-frame';
import { LinkifiedText } from './linkified-text';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FolderOpen,
  LoaderCircle,
  Paperclip,
  Reply,
  ReplyAll,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { useTheme } from '@/theme';
import type {
  AccountSummary,
  MailAddressSummary,
  MailFolderSummary,
  MailMessageDetail,
  MailMessageSummary,
  MailOutgoingAttachment,
  MessageMoveDestination,
} from '../../shared/accounts';
import { displayFolderName } from '../../shared/accounts';
import {
  splitQuotedText,
  type MailConversation,
} from '../../shared/conversations';
import {
  replyAllCcRecipients,
  replyRecipients,
  type ReplyMode,
} from '../../shared/replies';
import type { Status } from './app-shared';
import {
  addressLabel,
  addressDetails,
  fileSize,
  hasRemoteImages,
  htmlDocument,
  isEditableTarget,
  messageCountInFolder,
  messageDate,
  type FolderSelection,
  type MessageDetailLoadState,
} from './mail-common';
import { ConversationActions } from './conversation-actions';
import {
  ComposeDialog,
  type DraftDeletedEvent,
  type DraftSavedEvent,
} from './compose-dialog';

import { savedDraftContent } from './saved-draft';
import { SendDraftButton } from './send-draft-button';
import { ReplyComposer } from './reply-composer';
import { formatConversationForCopy } from './conversation-copy';
import { conversationPdfDocument } from './conversation-pdf';

function MessageBody({
  accountId,
  folderPath,
  message,
}: {
  accountId: string;
  folderPath: string;
  message: MailMessageDetail;
}) {
  const { theme, alwaysLoadRemoteImages } = useTheme();
  const [view, setView] = useState<'html' | 'text'>('html');
  const [originalColorsFor, setOriginalColorsFor] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showQuoted, setShowQuoted] = useState(false);
  const [remoteImagesLoadedFor, setRemoteImagesLoadedFor] = useState<string | null>(null);
  const [attachmentAction, setAttachmentAction] = useState<{ index: number; kind: 'open' | 'save' } | null>(null);
  const [attachmentStatus, setAttachmentStatus] = useState<Status | null>(null);
  const [savedAttachmentId, setSavedAttachmentId] = useState<string | null>(null);
  const [pendingLink, setPendingLink] = useState<string | null>(null);
  const textParts = splitQuotedText(message.text);
  const hasQuotedText = view === 'html' ? message.htmlHasQuotedText : Boolean(textParts.quoted);
  const messageKey = `${accountId}\0${folderPath}\0${message.uid}`;
  const originalColors = originalColorsFor === messageKey;
  const loadRemoteImages = alwaysLoadRemoteImages || remoteImagesLoadedFor === messageKey;
  const remoteImagesBlocked = Boolean(message.html && hasRemoteImages(message.html) && !loadRemoteImages);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          className="h-8 px-2 text-xs text-muted-foreground"
          aria-expanded={showDetails}
          onClick={() => setShowDetails((current) => !current)}
        >
          {showDetails ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          Details
        </Button>
        {message.html && (
          <div className="flex flex-wrap gap-1" aria-label="Message format">
            {view === 'html' && (
              <Button
                variant={originalColors ? 'secondary' : 'ghost'}
                className="h-8 px-3 text-xs"
                aria-pressed={originalColors}
                title="Use the sender’s original colors if this email is hard to read"
                onClick={() => setOriginalColorsFor(originalColors ? null : messageKey)}
              >
                Original colors
              </Button>
            )}
            <Button
              variant={view === 'html' ? 'secondary' : 'ghost'}
              className="h-8 px-3 text-xs"
              onClick={() => setView('html')}
            >
              HTML
            </Button>
            <Button
              variant={view === 'text' ? 'secondary' : 'ghost'}
              className="h-8 px-3 text-xs"
              onClick={() => setView('text')}
            >
              Plain text
            </Button>
          </div>
        )}
      </div>

      {showDetails && (
        <div className="mt-2 rounded-md bg-muted/40 px-3 py-2 text-xs leading-5 text-muted-foreground">
          <p className="break-words">
            From: <span className="font-medium text-foreground">{addressDetails(message.from)}</span>
          </p>
          <p className="break-words">To: {addressDetails(message.to)}</p>
          {message.cc.length > 0 && <p className="break-words">Cc: {addressDetails(message.cc)}</p>}
          {message.replyTo.length > 0 && (
            <p className="break-words">Reply-To: {addressDetails(message.replyTo)}</p>
          )}
        </div>
      )}

      {message.html && view === 'html' ? (
        <>
          {remoteImagesBlocked && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <span>Remote images are hidden to protect your privacy.</span>
              <Button
                variant="secondary"
                className="h-7 shrink-0 px-2.5 text-xs"
                onClick={() => setRemoteImagesLoadedFor(messageKey)}
              >
                Load images
              </Button>
            </div>
          )}
          <MessageHtmlFrame
            document={htmlDocument(message.html, showQuoted, theme, loadRemoteImages, originalColors)}
            onOpenLink={setPendingLink}
          />
        </>
      ) : (
        <div className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
          {textParts.visible
            ? <LinkifiedText text={textParts.visible} onOpenLink={setPendingLink} />
            : 'No new text in this reply.'}
          {showQuoted && textParts.quoted && (
            <div className="mt-5 border-l-2 border-border pl-4 text-muted-foreground">
              <LinkifiedText text={textParts.quoted} onOpenLink={setPendingLink} />
            </div>
          )}
        </div>
      )}

      {hasQuotedText && (
        <Button
          variant="ghost"
          className="mt-4 h-8 px-3 text-xs text-muted-foreground"
          onClick={() => setShowQuoted((current) => !current)}
        >
          {showQuoted ? 'Hide quoted text' : 'Show quoted text'}
        </Button>
      )}

      <AlertDialog open={pendingLink !== null} onOpenChange={(open) => { if (!open) setPendingLink(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Open this link?</AlertDialogTitle>
            <AlertDialogDescription className="break-all">
              This link will open in your default browser: {pendingLink}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingLink) void window.emzero.openExternalLink(pendingLink);
                setPendingLink(null);
              }}
            >
              Open link
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {message.attachments.some(({ related }) => !related) && (
        <section className="mt-6 border-t border-border pt-5" aria-label="Attachments">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Paperclip className="size-4" />
            Attachments
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {message.attachments
              .map((attachment, index) => ({ attachment, index }))
              .filter(({ attachment }) => !attachment.related)
              .map(({ attachment, index }) => (
                <div
                  key={`${attachment.filename}:${index}`}
                  className="flex overflow-hidden rounded-md border border-border bg-background text-xs"
                >
                  <button
                    type="button"
                    className="flex items-center gap-2 px-3 py-2 text-left hover:bg-accent disabled:opacity-60"
                    disabled={attachmentAction !== null}
                    title={`Open ${attachment.filename}`}
                    onClick={() => {
                      setAttachmentAction({ index, kind: 'open' });
                      setAttachmentStatus(null);
                      setSavedAttachmentId(null);
                      void window.emzero.messages
                        .openAttachment(accountId, folderPath, message.uid, index)
                        .then((result) =>
                          setAttachmentStatus({
                            kind: result.ok ? 'success' : 'error',
                            message:
                              result.message ??
                              (result.ok ? 'Attachment opened.' : 'Could not open attachment.'),
                          }),
                        )
                        .catch(() =>
                          setAttachmentStatus({
                            kind: 'error',
                            message: 'Could not open attachment.',
                          }),
                        )
                        .finally(() => setAttachmentAction(null));
                    }}
                  >
                    {attachmentAction?.index === index && attachmentAction.kind === 'open' ? (
                      <LoaderCircle className="size-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="size-3.5" />
                    )}
                    <span className="font-medium">{attachment.filename}</span>
                    <span className="text-muted-foreground">{fileSize(attachment.size)}</span>
                  </button>
                  <button
                    type="button"
                    className="border-l border-border px-2.5 hover:bg-accent disabled:opacity-60"
                    disabled={attachmentAction !== null}
                    aria-label={`Save ${attachment.filename}`}
                    title={`Save ${attachment.filename}`}
                    onClick={() => {
                      setAttachmentAction({ index, kind: 'save' });
                      setAttachmentStatus(null);
                      setSavedAttachmentId(null);
                      void window.emzero.messages
                        .saveAttachment(accountId, folderPath, message.uid, index)
                        .then((result) => {
                          if (!result.canceled) {
                            setAttachmentStatus({
                              kind: result.ok ? 'success' : 'error',
                              message:
                                result.message ??
                                (result.ok ? 'Attachment saved.' : 'Could not save attachment.'),
                            });
                            setSavedAttachmentId(result.savedAttachmentId ?? null);
                          }
                        })
                        .catch(() =>
                          setAttachmentStatus({
                            kind: 'error',
                            message: 'Could not save attachment.',
                          }),
                        )
                        .finally(() => setAttachmentAction(null));
                    }}
                  >
                    {attachmentAction?.index === index && attachmentAction.kind === 'save' ? (
                      <LoaderCircle className="size-3.5 animate-spin" />
                    ) : (
                      <Download className="size-3.5" />
                    )}
                  </button>
                </div>
              ))}
          </div>
          {attachmentStatus && (
            <p
              className={cn(
                'mt-2 text-xs',
                attachmentStatus.kind === 'success' ? 'text-success' : 'text-danger',
              )}
              role="status"
            >
              {attachmentStatus.message}
              {savedAttachmentId && (
                <button
                  type="button"
                  className="ml-2 inline-flex items-center gap-1 font-medium underline underline-offset-2"
                  onClick={() => void window.emzero.messages.revealSavedAttachment(savedAttachmentId)}
                >
                  <FolderOpen className="size-3.5" />
                  Show in folder
                </button>
              )}
            </p>
          )}
        </section>
      )}
    </>
  );
}

function ThreadMessageCard({
  selection,
  summary,
  threadMessages,
  isSavedDraft,
  draftEditorOpen,
  draftEditBlocked,
  onEditDraft,
  onCloseDraft,
  defaultExpanded,
  onReplySent,
  onDraftSaved,
  onDraftDeleted,
}: {
  selection: FolderSelection;
  summary: MailMessageSummary;
  threadMessages: MailMessageSummary[];
  isSavedDraft: boolean;
  draftEditorOpen: boolean;
  draftEditBlocked: boolean;
  onEditDraft: () => void;
  onCloseDraft: () => void;
  defaultExpanded: boolean;
  onReplySent: (message: MailMessageSummary) => void;
  onDraftSaved?: (event: DraftSavedEvent) => void;
  onDraftDeleted?: (event: DraftDeletedEvent) => void;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [state, setState] = useState<MessageDetailLoadState>({ status: 'loading' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [draftAttachments, setDraftAttachments] = useState<MailOutgoingAttachment[] | null>(
    isSavedDraft ? null : [],
  );
  const [draftHtml, setDraftHtml] = useState<string | undefined>(undefined);
  const [draftBcc, setDraftBcc] = useState<MailAddressSummary[]>([]);
  const [draftAttachmentError, setDraftAttachmentError] = useState<string | null>(null);
  const [deleteDraftConfirmationOpen, setDeleteDraftConfirmationOpen] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyMode, setReplyMode] = useState<ReplyMode>('reply');
  const [replySession, setReplySession] = useState(0);
  const senderAddresses = summary.from
    .map(({ address }) => address)
    .filter((address): address is string => Boolean(address))
    .join(', ') || 'Unknown sender address';
  const canReply = state.status === 'loaded' &&
    replyRecipients(selection.account, state.message).length > 0;
  const canReplyAll = canReply && state.status === 'loaded' &&
    replyAllCcRecipients(selection.account, state.message).length > 0;
  const openReply = (mode: ReplyMode) => {
    setReplyMode(mode);
    setReplySession((current) => current + 1);
    setReplyOpen(true);
  };

  useEffect(() => {
    if (!expanded || state.status !== 'loading') return;
    let active = true;
    void window.emzero.messages
      .get(selection.account.id, summary.folderPath, summary.uid)
      .then((result) => {
        if (!active) return;
        if (result.ok && result.messageDetail) {
          setState({ status: 'loaded', message: result.messageDetail });
        } else {
          setState({ status: 'error', message: result.message ?? 'Could not load message.' });
        }
      })
      .catch(() => {
        if (active) setState({ status: 'error', message: 'Could not load message.' });
      });
    return () => {
      active = false;
    };
  }, [expanded, isSavedDraft, refreshKey, selection.account.id, state.status, summary.folderPath, summary.uid]);

  useEffect(() => {
    if (
      !isSavedDraft ||
      !draftEditorOpen ||
      state.status !== 'loaded' ||
      draftAttachments !== null
    ) return;
    let active = true;
    void window.emzero.messages.prepareDraftAttachments(
      selection.account.id,
      summary.folderPath,
      summary.uid,
    ).then((result) => {
      if (!active) return;
      setDraftAttachments(result.attachments);
      setDraftHtml(result.html);
      setDraftBcc(result.bcc ?? []);
      setDraftAttachmentError(result.ok ? null : (result.message ?? 'Could not load draft attachments.'));
    }).catch(() => {
      if (!active) return;
      setDraftAttachments([]);
      setDraftAttachmentError('Could not load draft attachments.');
    });
    return () => { active = false; };
  }, [draftAttachments, draftEditorOpen, isSavedDraft, selection.account.id, state.status, summary.folderPath, summary.uid]);

  const retry = () => {
    setState({ status: 'loading' });
    setRefreshKey((current) => current + 1);
  };

  return (
    <article className="overflow-hidden border-b border-border/60 bg-card last:border-b-0">
      <div className="flex w-full items-center gap-4 rounded-lg py-4 hover:bg-secondary/40 focus-within:bg-secondary/40">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none"
          aria-expanded={expanded}
          onClick={() => {
            if (!draftEditorOpen && !replyOpen) setExpanded((current) => !current);
          }}
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-muted-foreground">
            {addressLabel(summary.from).charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{addressLabel(summary.from)}</p>
            <p
              className="truncate text-xs font-normal text-muted-foreground"
              title={`Sender address: ${senderAddresses}`}
            >
              From: {senderAddresses}
            </p>
            <p className="truncate text-xs text-muted-foreground">To: {addressLabel(summary.to)}</p>
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {expanded && state.status === 'loaded' && !isSavedDraft && !draftEditorOpen && (
            <Button
              variant="ghost"
              className="h-8 px-3 text-muted-foreground"
              disabled={replyOpen || !canReply}
              title={!canReply ? 'This message has no valid reply address.' : undefined}
              onClick={() => openReply('reply')}
            >
              <Reply className="size-4" />
              Reply
            </Button>
          )}
          {expanded && canReplyAll && !isSavedDraft && !draftEditorOpen && (
            <Button
              variant="ghost"
              className="h-8 px-3 text-muted-foreground"
              disabled={replyOpen}
              onClick={() => openReply('replyAll')}
            >
              <ReplyAll className="size-4" />
              Reply all
            </Button>
          )}
          {isSavedDraft && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
              Draft
            </span>
          )}
          <time dateTime={summary.sentAt ?? summary.receivedAt ?? undefined}>
            {messageDate(summary.sentAt ?? summary.receivedAt)}
          </time>
          <Button
            variant="ghost"
            className="size-8 px-0"
            aria-label={expanded ? 'Collapse message' : 'Expand message'}
            aria-expanded={expanded}
            disabled={draftEditorOpen || replyOpen}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="pb-7 pt-1">
          {state.status === 'loading' && (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              Loading message
            </div>
          )}
          {state.status === 'error' && (
            <div className="rounded-md bg-secondary p-4 text-sm">
              <p className="text-danger">{state.message}</p>
              <Button className="mt-3" variant="ghost" onClick={retry}>
                <RefreshCw className="size-4" />
                Try again
              </Button>
            </div>
          )}
          {state.status === 'loaded' && (
            <>
              {draftEditorOpen && draftAttachments === null ? (
                <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" />
                  Preparing draft
                </div>
              ) : draftEditorOpen ? (
                <ComposeDialog
                  open
                  accounts={[selection.account]}
                  defaultAccountId={selection.account.id}
                  composerKind="draft"
                  variant="inline"
                  initialDraft={savedDraftContent(selection.account, summary, state.message, {
                    attachments: draftAttachments ?? [],
                    html: draftHtml,
                    bcc: draftBcc,
                  })}
                  initialDraftReference={{ folderPath: summary.folderPath, uid: summary.uid }}
                  onOpenChange={(open) => { if (!open) onCloseDraft(); }}
                  onDraftSaved={onDraftSaved}
                  onSent={(sentMessage) => {
                    if (sentMessage) onReplySent(sentMessage);
                  }}
                  onDeleted={onDraftDeleted}
                />
              ) : <MessageBody
                accountId={selection.account.id}
                folderPath={summary.folderPath}
                message={state.message}
              />}
              {!draftEditorOpen && isSavedDraft ? (
                <div className="mt-6 flex justify-end gap-2 border-t border-border pt-5">
                  <Button
                    variant="ghost"
                    className="text-danger hover:text-danger"
                    onClick={() => setDeleteDraftConfirmationOpen(true)}
                  >
                    <Trash2 className="size-4" />
                    Delete
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={draftEditBlocked}
                    title={draftEditBlocked ? 'Close the current draft editor first.' : undefined}
                    onClick={onEditDraft}
                  >
                    Edit draft
                  </Button>
                  <SendDraftButton
                    account={selection.account}
                    summary={summary}
                    onError={setDraftAttachmentError}
                    onQueued={(event) => onDraftDeleted?.(event)}
                    onSent={onReplySent}
                  />
                </div>
              ) : !draftEditorOpen ? <ReplyComposer
                key={replySession}
                account={selection.account}
                summary={summary}
                message={state.message}
                threadMessages={threadMessages}
                open={replyOpen}
                mode={replyMode}
                onOpenChange={(open, mode) => {
                  if (open && !replyOpen) openReply(mode ?? 'reply');
                  else setReplyOpen(open);
                }}
                onSent={onReplySent}
                onDraftSaved={onDraftSaved}
                onDraftDeleted={onDraftDeleted}
              /> : null}
              {draftAttachmentError && (
                <p className="mt-3 text-xs text-danger" role="status">{draftAttachmentError}</p>
              )}
              <AlertDialog
                open={deleteDraftConfirmationOpen}
                onOpenChange={setDeleteDraftConfirmationOpen}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this draft?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This draft will be permanently removed from the mail server.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      onClick={() => {
                        const reference = {
                          folderPath: summary.folderPath,
                          uid: summary.uid,
                        };
                        setDeleteDraftConfirmationOpen(false);
                        onDraftDeleted?.({
                          accountId: selection.account.id,
                          references: [reference],
                        });
                        void window.emzero.messages.deleteDraft(
                          selection.account.id,
                          reference,
                        ).then((result) => {
                          if (!result.ok) {
                            onDraftSaved?.({ accountId: selection.account.id, reference });
                          }
                        }).catch(() => {
                          onDraftSaved?.({ accountId: selection.account.id, reference });
                        });
                      }}
                    >
                      <Trash2 className="size-4" />
                      Delete draft
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )}
        </div>
      )}
    </article>
  );
}

export function ConversationReader({
  accounts,
  selection,
  folders,
  conversation,
  onBack,
  navigationVariant = 'back',
  nativeWindow = false,
  busy,
  actionError,
  onSetUnread,
  onSetFlagged,
  onSetImportant,
  onSetColor,
  supportsEmzeroKeywords,
  onMove,
  onDelete,
  onReplySent,
  onDraftSaved,
  onDraftDeleted,
}: {
  accounts: AccountSummary[];
  selection: FolderSelection;
  folders: MailFolderSummary[];
  conversation: MailConversation;
  onBack: () => void;
  navigationVariant?: 'back' | 'close';
  nativeWindow?: boolean;
  busy: boolean;
  actionError: string | null;
  onSetUnread: (unread: boolean) => void;
  onSetFlagged: (flagged: boolean) => void;
  onSetImportant: (important: boolean, dueDate?: string) => void;
  onSetColor: (color: MailMessageSummary['color']) => void;
  supportsEmzeroKeywords: boolean;
  onMove: (destination: MessageMoveDestination) => void;
  onDelete: () => void;
  onReplySent: (message: MailMessageSummary) => void;
  onDraftSaved?: (event: DraftSavedEvent) => void;
  onDraftDeleted?: (event: DraftDeletedEvent) => void;
}) {
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const { markReadOnOpen, alwaysLoadRemoteImages } = useTheme();
  const markedReadConversation = useRef<string | null>(null);
  const nativeMacWindow = nativeWindow && window.emzero?.platform === 'darwin';
  const unread = conversation.messages.some(
    (message) => message.folderPath === selection.folder.path && message.unread,
  );
  const flagged = conversation.messages.some(
    (message) => message.folderPath === selection.folder.path && message.flagged,
  );
  const importantMessage = conversation.messages.find(
    (message) => message.folderPath === selection.folder.path && message.important,
  );
  const color = conversation.messages.find(
    (message) => message.folderPath === selection.folder.path && message.color,
  )?.color ?? null;
  const draftFolderPaths = new Set(
    folders.filter((folder) => folder.specialUse === '\\Drafts').map((folder) => folder.path),
  );
  const [activeDraftKey, setActiveDraftKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'copy' | 'pdf' | null>(null);
  const [exportStatus, setExportStatus] = useState<Status | null>(null);

  const loadConversationDetails = async () => {
    const ordered = [...conversation.messages].reverse();
    const details: MailMessageDetail[] = [];
    for (let offset = 0; offset < ordered.length; offset += 4) {
      const batch = await Promise.all(ordered.slice(offset, offset + 4).map(async (message) => {
        const result = await window.emzero.messages.get(selection.account.id, message.folderPath, message.uid);
        if (!result.ok || !result.messageDetail) {
          throw new Error(result.message ?? 'Could not load every message in this conversation.');
        }
        return result.messageDetail;
      }));
      details.push(...batch);
    }
    return details;
  };

  const copyConversation = async () => {
    setExporting('copy');
    setExportStatus(null);
    try {
      const details = await loadConversationDetails();
      await navigator.clipboard.writeText(formatConversationForCopy(conversation.subject, details));
      setExportStatus({ kind: 'success', message: 'Conversation copied.' });
    } catch (error) {
      setExportStatus({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not copy conversation.',
      });
    } finally {
      setExporting(null);
    }
  };

  const saveConversationPdf = async () => {
    setExporting('pdf');
    setExportStatus(null);
    try {
      const details = await loadConversationDetails();
      const result = await window.emzero.messages.exportPdf({
        title: conversation.subject,
        html: conversationPdfDocument(conversation.subject, details, alwaysLoadRemoteImages),
      });
      if (!result.canceled) {
        setExportStatus({
          kind: result.ok ? 'success' : 'error',
          message: result.message ?? (result.ok ? 'PDF saved.' : 'Could not save PDF.'),
        });
      }
    } catch (error) {
      setExportStatus({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not save PDF.',
      });
    } finally {
      setExporting(null);
    }
  };
  useEffect(() => {
    const key = `${selection.account.id}:${selection.folder.path}:${conversation.id}`;
    if (
      !markReadOnOpen ||
      !unread ||
      busy ||
      markedReadConversation.current === key
    ) return;
    markedReadConversation.current = key;
    onSetUnread(false);
  }, [busy, conversation.id, markReadOnOpen, onSetUnread, selection.account.id, selection.folder.path, unread]);

  const leaveConversation = useCallback(() => {
    onBack();
  }, [onBack]);

  useEffect(() => {
    if (nativeWindow) return;
    const back = () => {
      if (!document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')) {
        leaveConversation();
      }
    };
    const mouseBack = (event: MouseEvent) => {
      if (event.button !== 3) return;
      event.preventDefault();
      if (event.type === 'mouseup') back();
    };
    const unsubscribe = window.emzero.onReaderBack(back);
    window.addEventListener('mousedown', mouseBack, true);
    window.addEventListener('mouseup', mouseBack, true);
    window.addEventListener('emzero:reader-back', back);
    return () => {
      unsubscribe();
      window.removeEventListener('mousedown', mouseBack, true);
      window.removeEventListener('mouseup', mouseBack, true);
      window.removeEventListener('emzero:reader-back', back);
    };
  }, [leaveConversation, nativeWindow]);

  const setUnreadExplicitly = useCallback((nextUnread: boolean) => {
    onSetUnread(nextUnread);
  }, [onSetUnread]);

  useEffect(() => {
    const handleKeyboardShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditableTarget(event.target)) return;
      const browserBack = event.key === 'BrowserBack' ||
        (!event.shiftKey && !event.ctrlKey && (
          (event.altKey && !event.metaKey && event.key === 'ArrowLeft') ||
          (event.metaKey && !event.altKey && event.code === 'BracketLeft')
        ));
      if (event.key === 'Escape' || (browserBack && !nativeWindow)) {
        event.preventDefault();
        leaveConversation();
        return;
      }
      if (event.key === 'Delete') {
        event.preventDefault();
        deleteButtonRef.current?.click();
        return;
      }
      if (event.key.toLowerCase() === 'q' && event.ctrlKey && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        if (!busy) setUnreadExplicitly(!unread);
      }
    };
    window.addEventListener('keydown', handleKeyboardShortcut);
    return () => window.removeEventListener('keydown', handleKeyboardShortcut);
  }, [busy, leaveConversation, nativeWindow, setUnreadExplicitly, unread]);

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card">
      <header className={cn(
        'mail-pane-header flex items-center gap-3 border-b border-border/60 bg-card py-3 pl-16 pr-4 lg:px-4',
        window.emzero?.platform === 'darwin' && 'macos-content-header macos-titlebar-drag',
        nativeMacWindow && 'macos-native-window-header',
      )}>
        {navigationVariant === 'close' && !nativeMacWindow ? (
          <Button
            variant="ghost"
            className="size-9 px-0"
            aria-label="Close message"
            title="Close message"
            onClick={leaveConversation}
          >
            <X className="size-4" />
          </Button>
        ) : navigationVariant === 'back' ? (
          <Button variant="ghost" className="px-3" onClick={leaveConversation}>
            <ArrowLeft className="size-4" />
            Back
          </Button>
        ) : null}
        <span className="truncate text-sm text-muted-foreground">
          {selection.account.name} / {displayFolderName(selection.folder)}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {!nativeWindow && <Button
            variant="ghost"
            className="size-9 px-0"
            aria-label="Open conversation in new window"
            title="Open conversation in new window"
            onClick={() => {
              const target = conversation.messages.find(
                (message) => message.folderPath === selection.folder.path,
              ) ?? conversation.messages[0];
              void window.emzero.openMailWindow({
                kind: 'message',
                accountId: selection.account.id,
                folderPath: target.folderPath,
                uid: target.uid,
              });
            }}
          >
            <ExternalLink className="size-4" />
          </Button>}
          <ConversationActions
            accounts={accounts}
            sourceAccountId={selection.account.id}
            folders={folders}
            sourcePath={selection.folder.path}
            messageCount={messageCountInFolder(conversation, selection.folder.path)}
            unread={unread}
            flagged={flagged}
            important={Boolean(importantMessage)}
            dueDate={importantMessage?.dueDate ?? null}
            color={color}
            supportsEmzeroKeywords={supportsEmzeroKeywords}
            busy={busy}
            confirmPermanentDelete={selection.folder.specialUse === '\\Trash'}
            onSetUnread={setUnreadExplicitly}
            onSetFlagged={onSetFlagged}
            onSetImportant={onSetImportant}
            onSetColor={onSetColor}
            onMove={onMove}
            onDelete={onDelete}
            deleteButtonRef={deleteButtonRef}
          />
        </div>
      </header>
      {actionError && (
        <div className="border-b border-danger/20 bg-danger/8 px-4 py-3 text-xs text-danger">
          {actionError}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-[46rem]">
          <div className="mb-2 flex flex-col items-start gap-1 border-b border-border/60 pb-3">
            <h1 className="min-w-0 text-2xl font-semibold leading-snug tracking-tight sm:text-[28px]">
              {conversation.subject}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
              <span className="text-xs text-muted-foreground">
                {conversation.messages.length}{' '}
                {conversation.messages.length === 1 ? 'message' : 'messages'}
              </span>
              <Button type="button" variant="ghost" className="h-8 gap-1.5 px-2 text-xs"
                disabled={exporting !== null} onClick={() => void copyConversation()}>
                {exporting === 'copy' ? <LoaderCircle className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
                {exporting === 'copy' ? 'Copying…' : 'Copy conversation'}
              </Button>
              <Button type="button" variant="ghost" className="h-8 gap-1.5 px-2 text-xs"
                disabled={exporting !== null} onClick={() => void saveConversationPdf()}>
                {exporting === 'pdf' ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />}
                {exporting === 'pdf' ? 'Saving…' : 'Save as PDF'}
              </Button>
            </div>
          </div>
          {exportStatus && <p role="status" className={cn('mb-3 text-xs',
            exportStatus.kind === 'error' ? 'text-danger' : 'text-success')}>{exportStatus.message}</p>}
          <div className="space-y-3">
            {conversation.messages.map((message, index) => {
              const messageKey = `${message.folderPath}:${message.uid}`;
              const isSavedDraft = draftFolderPaths.has(message.folderPath);
              return (
                <ThreadMessageCard
                  key={messageKey}
                  selection={selection}
                  summary={message}
                  threadMessages={conversation.messages}
                  isSavedDraft={isSavedDraft}
                  draftEditorOpen={isSavedDraft && activeDraftKey === messageKey}
                  draftEditBlocked={activeDraftKey !== null && activeDraftKey !== messageKey}
                  onEditDraft={() => setActiveDraftKey(messageKey)}
                  onCloseDraft={() => setActiveDraftKey(null)}
                  defaultExpanded={
                    index === 0 ||
                    (isSavedDraft && (
                      selection.folder.specialUse === '\\Drafts' ||
                      activeDraftKey === messageKey
                    ))
                  }
                  onReplySent={onReplySent}
                  onDraftSaved={onDraftSaved}
                  onDraftDeleted={onDraftDeleted}
                />
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
