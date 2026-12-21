import { describe, expect, it } from 'vitest';
import type { AccountSummary, MailMessageDetail } from '../../shared/accounts';
import { validateSendDraft } from '../../shared/replies';
import { savedDraftContent } from './saved-draft';

const account = {
  id: 'a', name: 'Me', email: 'me@example.test',
  aliases: [{ address: 'support@example.test', name: 'Support' }],
} as AccountSummary;
const detail: MailMessageDetail = {
  uid: 4, messageId: '<draft@example.test>', subject: 'Re: Plans',
  from: [{ name: 'Support', address: 'support@example.test' }],
  to: [{ name: null, address: 'you@example.test' }],
  cc: [{ name: null, address: 'cc@example.test' }],
  replyTo: [], sentAt: null, text: 'Sounds good.', html: null, htmlHasQuotedText: false, attachments: [],
};
const thread = { inReplyTo: '<parent@example.test>', references: ['<parent@example.test>'] };

describe('savedDraftContent', () => {
  it('keeps the sender, every recipient, threading, and attachments', () => {
    const attachments = [{ id: 'f', filename: 'plan.pdf', size: 10 }];
    const bcc = [{ name: null, address: 'hidden@example.test' }];
    const draft = savedDraftContent(account, thread, detail, { attachments, html: '<p>Sounds good.</p>', bcc });
    expect(draft).toEqual({
      to: detail.to, cc: detail.cc, bcc, subject: 'Re: Plans', text: 'Sounds good.',
      html: '<p>Sounds good.</p>', ...thread, attachments, from: 'support@example.test',
    });
    expect(validateSendDraft(draft)).toBeNull();
  });

  it('treats display placeholders as missing content', () => {
    const noSubject = savedDraftContent(account, thread, { ...detail, subject: '(No subject)' }, { attachments: [] });
    expect(validateSendDraft(noSubject)).toBe('Enter a valid subject.');
    const noText = savedDraftContent(account, thread,
      { ...detail, text: 'This message has no readable text content.' }, { attachments: [] });
    expect(validateSendDraft(noText)).toBe('Write a message before sending.');
  });
});
