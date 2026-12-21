import { useRef, useState } from 'react';
import { LoaderCircle, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AccountSummary, MailMessageSummary, MailSendDraft } from '../../shared/accounts';
import { aliasSender, validateSendDraft } from '../../shared/replies';
import { rememberSkipSendConfirmation, storedSkipSendConfirmation } from './app-shared';
import type { DraftDeletedEvent } from './compose-dialog';
import { SendConfirmationDialog } from './compose-confirmations';
import { loadSavedDraft } from './saved-draft';
import { queueAndTrackSend } from './send-job';

/**
 * Sends a saved draft as it is, without opening the editor. The confirmation opens at once
 * from what the list already knows while the complete draft loads behind it.
 */
export function SendDraftButton({
  account,
  summary,
  compact = false,
  disabled = false,
  onError,
  onQueued,
  onSent,
}: {
  account: AccountSummary;
  summary: MailMessageSummary;
  /** Icon only, for list rows. */
  compact?: boolean;
  disabled?: boolean;
  onError: (message: string | null) => void;
  /** The message was handed off for delivery, so its draft can leave the list. */
  onQueued: (event: DraftDeletedEvent) => void;
  onSent?: (message: MailMessageSummary) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<MailSendDraft | null>(null);
  const [ready, setReady] = useState(false);
  // Cancelling, or starting again, makes a load still in flight irrelevant.
  const attempt = useRef(0);

  const stop = (message: string | null = null) => {
    attempt.current += 1;
    setBusy(false);
    setPreview(null);
    setReady(false);
    onError(message);
  };

  const send = async (draft: MailSendDraft) => {
    setPreview(null);
    const reference = { folderPath: summary.folderPath, uid: summary.uid };
    try {
      const result = await queueAndTrackSend(
        () => window.emzero.messages.send(account.id, draft, reference),
        (job) => { if (job.sentMessage) onSent?.(job.sentMessage); },
      );
      stop(result.ok ? null : result.message ?? 'Could not send this draft.');
      if (result.ok) onQueued({ accountId: account.id, references: [reference] });
    } catch {
      stop('Could not send this draft.');
    }
  };

  const start = async () => {
    const current = ++attempt.current;
    const skipConfirmation = storedSkipSendConfirmation();
    onError(null);
    setBusy(true);
    setReady(false);
    if (!skipConfirmation) {
      setPreview({
        to: summary.to, cc: [], bcc: [], subject: summary.subject, text: '',
        inReplyTo: null, references: [], attachments: [], ...aliasSender(account, summary.from),
      });
    }
    try {
      const draft = await loadSavedDraft(account, summary);
      if (attempt.current !== current) return;
      const problem = validateSendDraft(draft);
      if (problem) stop(`${problem} Open the draft to finish it.`);
      else if (skipConfirmation) await send(draft);
      else {
        setPreview(draft);
        setReady(true);
      }
    } catch (error) {
      if (attempt.current === current) stop(error instanceof Error ? error.message : 'Could not load this draft.');
    }
  };

  return (
    <>
      <Button
        variant={compact ? 'ghost' : 'default'}
        className={compact ? 'size-8 px-0 text-primary hover:text-primary' : undefined}
        aria-label="Send draft"
        title="Send draft"
        disabled={busy || disabled}
        onClick={() => void start()}
      >
        {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
        {!compact && 'Send'}
      </Button>
      <SendConfirmationDialog
        draft={preview}
        preparing={!ready}
        fromAddress={preview?.from ?? account.email}
        onCancel={() => stop()}
        onConfirm={(draft, dontShowAgain) => {
          if (dontShowAgain) rememberSkipSendConfirmation();
          void send(draft);
        }}
      />
    </>
  );
}
