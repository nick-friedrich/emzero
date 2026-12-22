import { expect, it, vi } from 'vitest';
import { senderAuthentication } from './agent-sender-check.js';

vi.mock('./demo-mail.js', () => ({ demoSenderHeaders: vi.fn() }));
vi.mock('./demo-profile.js', () => ({ demoModeEnabled: () => false }));
vi.mock('./mail-runtime.js', () => ({ withAccountImap: vi.fn() }));

const gmail = { imapHost: 'imap.gmail.com', email: 'me@gmail.com' };
const own = { imapHost: 'mail.me.example', email: 'me@me.example' };
const check = (lines: string[], from = 'billing@shop.example', account = gmail) =>
  senderAuthentication(lines.join('\r\n') + '\r\n\r\n', from, account);

it('reads folded Gmail results', () => {
  expect(
    check([
      'Received: from mail.shop.example (mail.shop.example. [192.0.2.1])',
      '        by mx.google.com with ESMTPS id x; Mon, 21 Dec 2026 10:00:00 -0800',
      'Authentication-Results: mx.google.com;',
      '       dkim=pass header.i=@shop.example header.s=s1;',
      '       spf=pass (google.com: domain of a@b.shop.example; ok) smtp.mailfrom=a@b.shop.example;',
      '       dmarc=pass (p=REJECT sp=REJECT) header.from=shop.example',
    ]),
  ).toMatchObject({
    verdict: 'pass',
    spf: { result: 'pass', domain: 'b.shop.example' },
    dkim: { result: 'pass', domain: 'shop.example' },
    dmarc: { result: 'pass', domain: 'shop.example' },
    reportedBy: 'mx.google.com',
  });
});

it('ignores results the sender wrote below the receiving server', () => {
  expect(
    check([
      'Received: from evil.example by mx.google.com; Mon, 21 Dec 2026 10:00:00 -0800',
      'Authentication-Results: mx.google.com; spf=pass smtp.mailfrom=evil.example; dmarc=fail header.from=shop.example',
      'Received: from a by b.evil.example; Mon, 21 Dec 2026 09:00:00 -0800',
      'Authentication-Results: mx.google.com; dkim=pass header.d=shop.example; dmarc=pass header.from=shop.example',
    ]),
  ).toMatchObject({ verdict: 'fail', dkim: { result: 'missing' }, dmarc: { result: 'fail' } });
});

it('does not trust results from an unrelated server', () => {
  expect(
    check(
      [
        'Received: from evil.example by mail.me.example; Mon, 21 Dec 2026 10:00:00 -0800',
        'Authentication-Results: mx.evil.example; dmarc=pass header.from=shop.example',
      ],
      undefined,
      own,
    ),
  ).toMatchObject({ verdict: 'unverified', trustedReporter: false });
});

it('ignores results smuggled into comments and quoted strings', () => {
  expect(
    check([
      'Authentication-Results: mx.google.com; spf=fail (a \\) b; dmarc=pass header.from=shop.example)',
      ' smtp.mailfrom="x; dmarc=pass header.from=shop.example"@evil.example',
    ]),
  ).toMatchObject({
    verdict: 'unverified',
    spf: { result: 'fail', domain: 'evil.example' },
    dmarc: { result: 'missing' },
  });
});

it('requires the DMARC domain to match the From address', () => {
  expect(
    check(['Authentication-Results: mx.google.com; dmarc=pass header.from=evil.example']),
  ).toMatchObject({ verdict: 'unverified', dmarc: { result: 'pass' } });
});

it('accepts Microsoft results without a server name only on Microsoft accounts', () => {
  const lines = [
    'Authentication-Results: spf=pass (sender IP is 192.0.2.1) smtp.mailfrom=shop.example;',
    ' dkim=none (message not signed) header.d=none;dmarc=pass action=none header.from=shop.example;',
  ];
  expect(
    check(lines, undefined, { imapHost: 'outlook.office365.com', email: 'me@outlook.com' }),
  ).toMatchObject({ verdict: 'pass', dkim: { result: 'none', domain: null } });
  expect(check(lines)).toMatchObject({ verdict: 'unverified', trustedReporter: false });
});

it('combines one header per method and prefers the envelope SPF check', () => {
  expect(
    check(
      [
        'Authentication-Results: dmarc.icloud.com; dmarc=pass header.from=shop.example',
        'Authentication-Results: dkim-verifier.icloud.com; dkim=fail header.d=list.example; dkim=pass header.d=shop.example',
        'Authentication-Results: spf.icloud.com; spf=none smtp.helo=mail.shop.example; spf=pass smtp.mailfrom=a@shop.example',
      ],
      undefined,
      { imapHost: 'imap.mail.me.com', email: 'me@icloud.com' },
    ),
  ).toMatchObject({ verdict: 'pass', spf: { result: 'pass' }, dkim: { result: 'pass' } });
});

it('reports missing headers as unverified', () => {
  expect(check(['Received: from a by mx.google.com; Mon, 21 Dec 2026 10:00:00 -0800'])).toMatchObject({
    verdict: 'unverified',
    spf: { result: 'missing' },
    reportedBy: null,
  });
});
