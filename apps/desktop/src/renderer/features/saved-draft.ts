import type {
  AccountSummary,
  AttachmentSelectionResult,
  MailMessageDetail,
  MailMessageSummary,
  MailSendDraft,
} from '../../shared/accounts';
import { aliasSender } from '../../shared/replies';

// The reader shows these for missing content; they must never be sent as the content itself.
const missingText = 'This message has no readable text content.';
const missingSubject = '(No subject)';

/** Rebuilds the sendable message from a saved draft, for editing or sending it as it is. */
export function savedDraftContent(
  account: AccountSummary,
  summary: Pick<MailMessageSummary, 'inReplyTo' | 'references'>,
  detail: MailMessageDetail,
  prepared: Pick<AttachmentSelectionResult, 'attachments' | 'html' | 'bcc'>,
): MailSendDraft {
  return {
    to: detail.to,
    cc: detail.cc,
    bcc: prepared.bcc ?? [],
    subject: detail.subject === missingSubject ? '' : detail.subject,
    text: detail.text === missingText ? '' : detail.text,
    html: prepared.html,
    inReplyTo: summary.inReplyTo,
    references: summary.references,
    attachments: prepared.attachments,
    ...aliasSender(account, detail.from),
  };
}

/** Loads a saved draft for sending; unlike the editor, it refuses one that loaded incompletely. */
export async function loadSavedDraft(
  account: AccountSummary,
  summary: MailMessageSummary,
): Promise<MailSendDraft> {
  const [detail, prepared] = await Promise.all([
    window.emzero.messages.get(account.id, summary.folderPath, summary.uid),
    window.emzero.messages.prepareDraftAttachments(account.id, summary.folderPath, summary.uid),
  ]);
  if (!detail.ok || !detail.messageDetail) throw new Error(detail.message ?? 'Could not load this draft.');
  if (!prepared.ok) throw new Error(prepared.message ?? 'Could not load this draft.');
  return savedDraftContent(account, summary, detail.messageDetail, prepared);
}
