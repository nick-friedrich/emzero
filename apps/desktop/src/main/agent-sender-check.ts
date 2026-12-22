import type { MailMessageSummary } from '../shared/accounts.js';
import type { StoredAccount } from './account-storage.js';
import { demoSenderHeaders } from './demo-mail.js';
import { demoModeEnabled } from './demo-profile.js';
import { withAccountImap } from './mail-runtime.js';

interface AuthenticationResult {
  method: string;
  result: string;
  domain: string | null;
  properties: Record<string, string>;
}

// Providers whose receiving servers identify themselves by a domain other than their IMAP host.
const reporterDomains: Record<string, string> = {
  'imap.gmail.com': 'google.com',
  'imap.fastmail.com': 'messagingengine.com',
  'imap.mail.me.com': 'icloud.com',
};
const microsoftHost = /(^|\.)(outlook|office365)\.com$/;

/** Drops comments and splits on semicolons outside quotes: sender-controlled text can sit in both. */
function clauses(value: string): string[] {
  const parts = [''];
  let depth = 0;
  let quoted = false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (character === '\\' && (quoted || depth)) {
      index += 1;
      if (!depth) parts[parts.length - 1] += value[index] ?? '';
    } else if (character === '"' && !depth) {
      quoted = !quoted;
    } else if (!quoted && character === '(') {
      depth += 1;
    } else if (!quoted && character === ')' && depth) {
      depth -= 1;
      if (!depth) parts[parts.length - 1] += ' ';
    } else if (depth) {
      continue;
    } else if (character === ';' && !quoted) {
      parts.push('');
    } else {
      // Quoted whitespace must not start a new property.
      parts[parts.length - 1] += quoted && /\s/.test(character) ? '_' : character;
    }
  }
  return parts.map((part) => part.trim());
}

function domainOf(value: string | null | undefined): string | null {
  const domain = value?.split('@').pop()?.replace(/[<>]/g, '').replace(/\.$/, '').toLowerCase();
  return domain && domain.includes('.') ? domain : null;
}

function parseResults(value: string) {
  const parts = clauses(value);
  // Microsoft omits the reporting server and starts with the first result.
  const reportedBy = parts[0].includes('=')
    ? null
    : (parts.shift()?.split(/\s+/)[0].toLowerCase() || null);
  const results = parts.flatMap((part): AuthenticationResult[] => {
    const [first, ...rest] = part.replace(/\s*=\s*/g, '=').split(/\s+/);
    const match = /^(spf|dkim|dmarc)(?:\/\d+)?=([a-z]+)$/i.exec(first);
    if (!match) return [];
    const properties: Record<string, string> = {};
    for (const token of rest) {
      const property = /^((?:header|smtp)\.[a-z]+)=(.+)$/i.exec(token);
      if (property) properties[property[1].toLowerCase()] ??= property[2];
    }
    const method = match[1].toLowerCase();
    const identity = {
      spf: properties['smtp.mailfrom'] ?? properties['smtp.helo'],
      dkim: properties['header.d'] ?? properties['header.i'],
      dmarc: properties['header.from'],
    }[method];
    return [{ method, result: match[2].toLowerCase(), domain: domainOf(identity), properties }];
  });
  return { reportedBy, results };
}

const within = (domain: string, parent: string) => domain === parent || domain.endsWith(`.${parent}`);

/** Whether two hosts share a registrable domain, erring towards no for suffixes such as co.uk. */
function sameOrganization(left: string, right: string): boolean {
  if (within(left, right) || within(right, left)) return right.includes('.') && left.includes('.');
  const root = (host: string) => {
    const labels = host.split('.');
    return labels.slice((labels.at(-2)?.length ?? 0) > 3 ? -2 : -3).join('.');
  };
  return root(left) === root(right);
}

/**
 * Reads the receiving server's verdict from raw headers. Servers prepend their
 * headers, so anything further down may have been written by the sender.
 */
export function senderAuthentication(
  source: string,
  fromAddress: string | null,
  account: { imapHost: string; email: string },
) {
  const headers = source
    .split(/\r?\n(?![ \t])/)
    .flatMap((line) => {
      const colon = line.indexOf(':');
      return colon > 0
        ? [{
            name: line.slice(0, colon).trim().toLowerCase(),
            value: line.slice(colon + 1).replace(/\r?\n[ \t]+/g, ' ').trim(),
          }]
        : [];
    });
  const start = headers.findIndex(({ name }) => name === 'authentication-results');
  const top = start < 0 ? null : parseResults(headers[start].value);
  const reportedBy = top?.reportedBy ?? null;
  const results = [...(top?.results ?? [])];
  // Some providers write one header per method. Stop at the next hop.
  for (const { name, value } of start < 0 ? [] : headers.slice(start + 1)) {
    if (name === 'received') break;
    if (name !== 'authentication-results' || !reportedBy) continue;
    const next = parseResults(value);
    if (next.reportedBy && sameOrganization(next.reportedBy, reportedBy)) results.push(...next.results);
  }

  const imapHost = account.imapHost.toLowerCase();
  const received = headers.flatMap(({ name, value }, index) => {
    const host = name === 'received' ? /\bby\s+([^\s;]+)/i.exec(clauses(value).join(' '))?.[1] : null;
    return host?.includes('.') ? [{ host: host.toLowerCase(), index }] : [];
  });
  const above = received.filter(({ index }) => index < start);
  const ownHosts = [
    imapHost,
    reporterDomains[imapHost],
    domainOf(account.email),
    ...(above.length ? above : received.slice(0, 1)).map(({ host }) => host),
  ].filter((host): host is string => Boolean(host));
  const trustedReporter = reportedBy
    ? ownHosts.some((host) => sameOrganization(reportedBy, host))
    : Boolean(top) && microsoftHost.test(imapHost);

  const outcome = (method: string) => {
    let matches = results.filter((entry) => entry.method === method);
    // The HELO check is secondary to the envelope sender's.
    if (method === 'spf' && matches.some((entry) => entry.properties['smtp.mailfrom']))
      matches = matches.filter((entry) => entry.properties['smtp.mailfrom']);
    // One valid signature is enough for DKIM. Conflicting SPF or DMARC results are not a pass.
    const chosen =
      matches.find((entry) => (entry.result === 'pass') === (method === 'dkim')) ?? matches[0];
    return { result: chosen?.result ?? 'missing', domain: chosen?.domain ?? null };
  };
  const spf = outcome('spf');
  const dkim = outcome('dkim');
  const dmarc = outcome('dmarc');
  const fromDomain = domainOf(fromAddress);
  const aligned = Boolean(fromDomain && dmarc.domain && within(fromDomain, dmarc.domain));

  let verdict: 'pass' | 'fail' | 'unverified' = 'unverified';
  let explanation: string;
  if (!top) {
    explanation = 'The receiving server recorded no authentication results.';
  } else if (!trustedReporter) {
    explanation =
      'These results could not be tied to the receiving server and may have been written by the sender.';
  } else if (dmarc.result === 'fail') {
    verdict = 'fail';
    explanation = 'DMARC failed: the From address may be forged.';
  } else if (dmarc.result === 'pass' && aligned) {
    verdict = 'pass';
    explanation =
      'The message was authorized by the From domain. This does not prove that the domain or its owner is trustworthy: check for lookalike domains.';
  } else if (dmarc.result === 'pass') {
    explanation = 'DMARC passed, but its domain could not be matched to the From address.';
  } else {
    explanation =
      'There is no DMARC pass. An SPF or DKIM pass only covers the domain listed with it, which can differ from the From address.';
  }
  return { verdict, explanation, fromDomain, spf, dkim, dmarc, reportedBy, trustedReporter };
}

export async function checkMessageSender(account: StoredAccount, message: MailMessageSummary) {
  const from = message.from[0]?.address ?? null;
  const source = demoModeEnabled()
    ? demoSenderHeaders(account, from)
    : await withAccountImap(account, async (imap) => {
        const lock = await imap.getMailboxLock(message.folderPath, { readOnly: true });
        try {
          const fetched = await imap.fetchOne(
            message.uid,
            { envelope: true, headers: ['authentication-results', 'received'] },
            { uid: true },
          );
          if (!fetched || !fetched.headers || (fetched.envelope?.messageId ?? null) !== message.messageId)
            return null;
          return fetched.headers.toString('utf8');
        } finally {
          lock.release();
        }
      });
  return source === null
    ? null
    : senderAuthentication(source, from, { imapHost: account.imap.host, email: account.email });
}
